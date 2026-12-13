import type { DiscussionRecord, DiscussionSeed } from "./ashtray";
import type { Dispatch, StartedTurn } from "./turn-start";
import { discussionPreview, verifyVideos } from "./ashtray";
import { nullable, optional } from "./protocol-fields";
import { CodexConnectionError } from "./connection-error";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import { LiveTranscript } from "./transcript";
import type { Options } from "./turn-options";
import type { Submission } from "./service-types";
import { hasText } from "#src/shared/text";
import { startParams } from "./turn-start";

type DeliveryOptions = Pick<Options, "conversation" | "handleTurn" | "history" | "settings" | "transport">;

const includesVideo = ({ attachments, input }: DeepReadonly<Context>): boolean =>
  attachments?.some(part => part.type === "video") === true || input.images?.some(image => Boolean(image.video)) === true;

const turnLabel = (context: DeepReadonly<Context>): string => {
  if (context.discussion || context.discussionContinuation) {
    return "Ashtray discussion";
  }
  if (context.mode === "implementing") {
    return "Approved implementation";
  }
  if (context.attempt?.type === "ashtray-observation") {
    return "Ashtray observation";
  }
  if (context.mode === "drafting") {
    return "Ashtray draft";
  }
  return "Chat";
};

const discardDiscussion = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Discard removes live and saved discussion state.
  { conversation, history }: Pick<DeliveryOptions, "conversation" | "history">,
  threadId: string,
  clientId: string,
): Promise<void> => {
  conversation.fresh.delete(threadId);
  conversation.patchGeneration(clientId, { chat: optional(), threadId: nullable() });
  try {
    await history.discardChat(threadId);
  } catch (error) {
    conversation.update({ error: `Could not discard the discussion. ${String(error)}` });
  }
  conversation.historyChanged(threadId);
};

class TurnDelivery {
  private readonly options: DeliveryOptions;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Delivery updates live submission state.
  public constructor(options: DeliveryOptions) {
    this.options = options;
  }

  public async registerDiscussion(
    threadId: string,
    { clientId, input, seed }: DeepReadonly<{ clientId: string; input: Context["input"]; seed: DiscussionSeed }>,
  ): Promise<DiscussionRecord> {
    const { draftName, fork, sourceThreadId, type } = seed;
    const record: DiscussionRecord = {
      createdAt: Date.now(),
      draftName,
      firstClientId: clientId,
      ...(fork && { forked: true }),
      imageCount: input.images?.length ?? 0,
      posted: false,
      question: input.text,
      sourceThreadId,
      threadId,
      type,
    };
    try {
      await this.options.settings.draftDiscussions?.write(record);
      if (fork) {
        await this.prepareDiscussionFork(record, fork.clientId);
      }
    } catch (error) {
      await discardDiscussion(this.options, threadId, clientId);
      throw error;
    }
    return record;
  }

  private async prepareDiscussionFork(record: DiscussionRecord, sourceClientId: string): Promise<void> {
    const { sourceThreadId, threadId } = record;
    const { videos } = this.options.settings.images;
    if (videos.hasVideos(sourceThreadId)) {
      await videos.fork(sourceThreadId, threadId, [sourceClientId]);
    }
    await this.setDiscussionName(record);
  }

  private async setDiscussionName(record: DiscussionRecord): Promise<void> {
    const { threadId } = record;
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh && hasText(fresh.chat.name)) {
      const name = discussionPreview(record);
      try {
        await this.options.transport.request("thread/name/set", { name, threadId });
        fresh.chat = { ...fresh.chat, name };
      } catch (error) {
        if (error instanceof CodexConnectionError) {
          throw error;
        }
        // A title update can fail independently of the discussion.
      }
    }
  }

  public async start(
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Dispatch owns the pinned schema and live submission.
    { dispatch, submission }: Readonly<{ dispatch: Dispatch; submission: Submission }>,
  ): Promise<{ threadId: string }> {
    const { threadId } = dispatch;
    if (includesVideo(context)) {
      await this.bindVideos(context, threadId, submission);
    }
    if (submission.delivery.stage === "cancelingPreparation" && this.options.conversation.submissions.get(context.clientId) === submission) {
      await this.cancelDispatch(submission, dispatch);
      return { threadId };
    }
    await this.dispatchTurn(context, { dispatch, submission });
    return { threadId };
  }

  private async bindVideos(
    { attachments = [], clientId, input, discussion }: DeepReadonly<Context>, threadId: string, submission: Submission,
  ): Promise<void> {
    const { videos } = this.options.settings.images;
    try {
      // Bind the ordered media before Codex can echo the turn or the connection can drop.
      await verifyVideos(videos, attachments);
      const images = attachments.map((part, index) => {
        if (part.type === "video") { return { video: { file: true as const, id: part.id } }; }
        return { video: input.images?.[index]?.video };
      });
      await videos.bind({ clientId, images, preview: this.options.conversation.fresh.get(threadId)?.chat.preview ?? "", threadId });
    } catch (error) {
      if (discussion) {
        await discardDiscussion(this.options, threadId, clientId);
      }
      throw error;
    }
    if (submission.delivery.stage !== "preparing") {
      await videos.unbind(threadId, clientId);
    }
  }

  private async cancelDispatch(
    submission: Submission,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The prepared request carries the pinned recursive schema.
    { threadId, worktree, discussion }: Dispatch,
  ): Promise<void> {
    const { conversation, settings } = this.options;
    const { clientId } = submission;
    if (hasText(worktree)) {
      settings.managedCi?.finish(threadId, clientId, false);
    }
    const discard = discussion && discardDiscussion(this.options, threadId, clientId);
    conversation.transition(submission, "cancel");
    if (discard) {
      await discard;
      throw new Error("The discussion stopped before its first question was sent.");
    }
  }

  private async sendTurn(
    context: DeepReadonly<Context>,
    submission: Submission,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Pass the recursive output schema through to the transport.
    dispatch: Dispatch,
  ): Promise<StartedTurn> {
    const params = startParams(context, dispatch);
    const origin = { chatId: dispatch.threadId, label: turnLabel(context) };
    if (!this.options.conversation.transition(submission, "dispatch")) {
      throw new CodexConnectionError("The turn could not be dispatched.");
    }
    try {
      return await this.options.transport.startTurn(params, origin);
    } catch (error) {
      const { conversation } = this.options;
      if (!(error instanceof CodexConnectionError) &&
        conversation.submissions.get(context.clientId) === submission && !hasText(conversation.getGeneration(context.clientId)?.turnId)) {
        await this.discardRejected(context, dispatch.threadId);
      }
      throw error;
    }
  }

  private async discardRejected(context: DeepReadonly<Context>, threadId: string): Promise<void> {
    if (context.discussion) {
      await discardDiscussion(this.options, threadId, context.clientId);
    } else if (includesVideo(context)) {
      await this.options.settings.images.videos.unbind(threadId, context.clientId);
    }
  }

  private async dispatchTurn(
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Dispatch owns the pinned schema and live submission.
    { dispatch, submission }: Readonly<{ dispatch: Dispatch; submission: Submission }>,
  ): Promise<void> {
    const { discussion, threadId, worktree } = dispatch;
    submission.transcript = new LiveTranscript(context.mode, {
      discussion, projectImage: this.options.settings.images.projector(threadId, worktree ?? context.cwd),
    });
    submission.pendingStart = {
      speed: dispatch.speed, startingSettings: dispatch.startingSettings,
      ...(context.mode === "chat" && !hasText(context.input.threadId) && !discussion && !context.discussionContinuation &&
        { nameInput: context.input.text }),
    };
    const { turn } = await this.sendTurn(context, submission, dispatch);
    if (this.options.conversation.submissions.get(context.clientId) === submission) {
      await this.options.handleTurn(threadId, turn);
    }
    await this.markPosted(context, threadId, turn.id);
  }

  private async markPosted(context: DeepReadonly<Context>, threadId: string, turnId: string): Promise<void> {
    if (includesVideo(context)) {
      await this.options.settings.images.videos.confirm(threadId, context.clientId).catch(() => {
        // Reconnection checks pending videos against the saved user message.
      });
    }
    if (context.discussion) {
      await this.options.settings.draftDiscussions?.markPosted(threadId, turnId).catch(() => {
        // A later read can confirm delivery from the saved turn.
      });
      this.options.conversation.historyChanged(threadId);
    }
  }
}

export { TurnDelivery, discardDiscussion };
