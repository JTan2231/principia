import type { DiscussionRecord, DiscussionSeed } from "./draft-discussion";
import type { Dispatch, StartedTurn } from "./turn-start";
import { nullable, optional } from "./protocol-fields";
import { CodexConnectionError } from "./connection-error";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import { LiveTranscript } from "./transcript";
import type { Options } from "./turn-options";
import type { Submission } from "./service-types";
import { hasText } from "#src/shared/text";
import { startParams } from "./turn-start";

type DeliveryOptions = Pick<Options, "conversation" | "handleTurn" | "settings" | "transport">;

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
    const { draftName, sourceThreadId } = seed;
    const record: DiscussionRecord = {
      createdAt: Date.now(),
      draftName,
      firstClientId: clientId,
      imageCount: input.images?.length ?? 0,
      posted: false,
      question: input.text,
      sourceThreadId,
      threadId,
    };
    try {
      await this.options.settings.draftDiscussions?.write(record);
    } catch (error) {
      await this.discardDiscussion(threadId, clientId);
      throw error;
    }
    return record;
  }

  public async start(
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Dispatch owns the pinned schema and live submission.
    { dispatch, submission }: Readonly<{ dispatch: Dispatch; submission: Submission }>,
  ): Promise<{ threadId: string }> {
    const { threadId } = dispatch;
    if (this.options.conversation.getGeneration(context.clientId)?.phase === "stopping") {
      await this.cancelDispatch(context.clientId, dispatch);
      return { threadId };
    }
    await this.dispatchTurn(context, { dispatch, submission });
    return { threadId };
  }

  private async discardDiscussion(threadId: string, clientId: string): Promise<void> {
    const { conversation, settings, transport } = this.options;
    conversation.fresh.delete(threadId);
    conversation.patchGeneration(clientId, { chat: optional(), threadId: nullable() });
    await Promise.allSettled([
      settings.draftDiscussions?.remove(threadId),
      transport.request("thread/delete", { threadId }),
    ]);
    conversation.historyChanged(threadId);
  }

  private async cancelDispatch(
    clientId: string,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The prepared request carries the pinned recursive schema.
    { threadId, worktree, discussion }: Dispatch,
  ): Promise<void> {
    const { conversation, settings } = this.options;
    if (hasText(worktree)) {
      settings.managedCi?.finish(threadId, clientId, false);
    }
    conversation.patchGeneration(clientId, { phase: "interrupted" });
    conversation.submissions.delete(clientId);
    if (discussion) {
      await this.discardDiscussion(threadId, clientId);
      throw new Error("The discussion stopped before its first question was sent.");
    }
  }

  private async sendTurn(
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Pass the recursive output schema through to the transport.
    dispatch: Dispatch,
  ): Promise<StartedTurn> {
    try {
      return await this.options.transport.request("turn/start", startParams(context, dispatch));
    } catch (error) {
      const generation = this.options.conversation.getGeneration(context.clientId);
      if (dispatch.discussion && !(error instanceof CodexConnectionError) && !hasText(generation?.turnId)) {
        await this.discardDiscussion(dispatch.threadId, context.clientId);
      }
      throw error;
    }
  }

  private async dispatchTurn(
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Dispatch owns the pinned schema and live submission.
    { dispatch, submission }: Readonly<{ dispatch: Dispatch; submission: Submission }>,
  ): Promise<void> {
    const { discussion, threadId, worktree } = dispatch;
    const projectImage = this.options.settings.images.projector(threadId, worktree ?? context.cwd);
    submission.transcript = new LiveTranscript(context.mode, { discussion, projectImage });
    submission.turnRequested = true;
    const { turn } = await this.sendTurn(context, dispatch);
    if (this.options.conversation.submissions.get(context.clientId) === submission) {
      await this.options.handleTurn(threadId, turn);
    }
    if (discussion) {
      await this.options.settings.draftDiscussions?.markPosted(threadId).catch(() => {
        // A later read can confirm delivery from the saved turn.
      });
      this.options.conversation.historyChanged(threadId);
    }
  }
}

export { implementationMode } from "./turn-start";
export { TurnDelivery };
