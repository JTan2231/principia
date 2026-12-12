/* oxlint-disable import/max-dependencies -- A submission coordinates Codex threads, proposals, input, and activity. */
import { ASHTRAY_APPROVAL_LABEL, LiveTranscript, PREVIEW_LENGTH } from "./transcript";
import type { AshtrayChat, Message, ProjectFolder } from "#src/shared/rpc";
import type { Params, Submission } from "./service-types";
import { ashtrayDeveloperInstructions, ashtrayObservationOutputSchema, ashtrayOutputSchema } from "./ashtray";
import { currentOrigin, recordChat, requester } from "#devices/origins";
import { draftAttempt, submissionMode } from "./submission-context";
import { nullable, optional } from "./protocol-fields";
import { CodexConnectionError } from "./connection-error";
import type { Context } from "./submission-context";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Dispatch } from "./turn-start";
import type { Options } from "./turn-options";
import type { Request } from "./turn-requests";
import { TurnDelivery } from "./turn-delivery";
import { TurnRequests } from "./turn-requests";
import { checkProjectPath } from "./projects";
import { hasText } from "#src/shared/text";
import { prepareThread } from "./submission-thread";
import { settleActivity } from "./activity-message";

type TurnInput = Params<"send">;
type ApprovalInput = Params<"approveAshtrayDraft">;
interface SubmissionReply { threadId: string }
type GuardDiscussionFork = (sourceId: string, send: () => Promise<SubmissionReply>) => Promise<SubmissionReply>;

const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Codex could not complete the operation.";
};

class TurnSubmission {
  private readonly delivery: TurnDelivery;
  private readonly options: Options;
  private readonly requests: TurnRequests;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    this.options = options;
    this.delivery = new TurnDelivery(options);
    this.requests = new TurnRequests(options);
  }

  public async sendMessage(input: TurnInput, guardFork?: GuardDiscussionFork): Promise<SubmissionReply> {
    const request = await this.requests.message(input);
    const fork = request.discussion?.fork;
    if (fork && guardFork) {
      return guardFork(fork.threadId, async () => this.submitTurn(request));
    }
    return this.submitTurn(request);
  }

  public async approveAshtrayDraft(input: ApprovalInput): Promise<{ threadId: string }> {
    return this.submitTurn(await this.requests.approval(input));
  }

  private async context({ input, ashtray, ciScope, discussion, discussionContinuation, imageInputs }: DeepReadonly<Request>): Promise<Context> {
    const { projectId, clientId = crypto.randomUUID() } = input;
    const [folder, instructions] = await Promise.all([
      this.requireFolder(projectId), this.options.history.projectThreads.instructions(projectId),
    ]);
    const mode = submissionMode(ashtray);
    let draftingInstructions = optional<string>();
    if (mode === "drafting") {
      const guidelines = folder && await this.options.settings.readAshtrayGuidelines?.(folder.id);
      draftingInstructions = ashtrayDeveloperInstructions(guidelines, ashtray?.type);
    }
    const permissions = input.permissions ?? "read-only";
    return {
      attempt: draftAttempt(ashtray, { clientId, permissions, projectId: folder?.id }),
      ciScope,
      clientId,
      cwd: folder?.path ?? discussion?.fork?.cwd ?? discussionContinuation?.cwd ?? this.options.settings.cwd,
      discussion,
      discussionContinuation,
      draftingInstructions,
      folder,
      imageInputs,
      input,
      instructions,
      mode,
      permissions,
      ...(hasText(input.threadId) && { previousDraft: ashtray }),
    };
  }

  private async requireFolder(projectId?: string): Promise<ProjectFolder | undefined> {
    if (hasText(projectId)) {
      return this.options.projects.requireFolder(projectId);
    }
    return optional();
  }

  private async submitTurn(request: DeepReadonly<Request>): Promise<{ threadId: string }> {
    const context = await this.context(request);
    requester.getStore()?.check(context.folder?.id, context.permissions);
    this.checkDuplicate(context.clientId);
    const submission = this.trackSubmission(context);
    let managed = false;
    try {
      const prepared = await this.prepare(context);
      return await this.dispatchImplementation(prepared.threadId, context, async (worktree) => {
        managed = hasText(worktree);
        requester.getStore()?.check(context.folder?.id, context.permissions);
        if (!hasText(context.input.threadId)) { await recordChat(prepared.threadId); }
        return this.delivery.start(context, { dispatch: { ...prepared, worktree }, submission });
      });
    } catch (error) {
      this.failSubmission(submission, error, managed);
      throw error;
    }
  }

  private async prepare(context: DeepReadonly<Context>): Promise<Dispatch> {
    if (context.mode === "implementing") { await this.recordApproval(context); }
    const thread = await prepareThread(this.options, context);
    if (context.discussion) {
      const discussion = await this.delivery.registerDiscussion(thread.threadId, {
        clientId: context.clientId,
        input: context.input,
        seed: context.discussion,
      });
      this.publishFreshChat(thread.threadId, context);
      return { ...thread, discussion, imageInputs: context.imageInputs };
    }
    this.publishFreshChat(thread.threadId, context);
    const outputSchema = await this.prepareDispatch(thread.threadId, context);
    return { ...thread, imageInputs: context.imageInputs, outputSchema };
  }

  private async startDraft(
    threadId: string, attempt: DeepReadonly<AshtrayChat>, previous?: DeepReadonly<AshtrayChat>,
  ): Promise<Dispatch["outputSchema"]> {
    if (!await this.ashtrayStorage().replace(threadId, nullable(previous), attempt)) {
      throw new Error("The Ashtray chat changed. Reopen the chat before sending another message.");
    }
    if (attempt.type === "ashtray-observation") {
      return ashtrayObservationOutputSchema;
    }
    return ashtrayOutputSchema;
  }

  private async prepareDispatch(
    threadId: string,
    { attempt, folder, mode, input, previousDraft }: DeepReadonly<Context>,
  ): Promise<Dispatch["outputSchema"]> {
    if (folder) {
      await checkProjectPath(folder.path);
    }
    if (mode === "drafting" && attempt) {
      return this.startDraft(threadId, attempt, previousDraft);
    }
    if (mode === "chat" && input.permissions) {
      await this.options.settings.chatPermissions?.write(threadId, input.permissions);
    }
    return optional();
  }

  private previousGeneration(threadId?: string): ReturnType<Options["conversation"]["findGeneration"]> {
    if (hasText(threadId)) {
      return this.options.conversation.findGeneration(threadId);
    }
    return optional();
  }

  private checkDuplicate(clientId: string): void {
    if (Object.hasOwn(this.options.conversation.snapshot.generations, clientId)) {
      throw new Error("This message was already submitted.");
    }
  }

  private trackSubmission({ input, clientId, mode, attempt, permissions }: DeepReadonly<Context>): Submission {
    const { threadId, text } = input;
    const previous = this.previousGeneration(threadId);
    let userText = text;
    if (mode === "implementing") {
      userText = ASHTRAY_APPROVAL_LABEL;
    }
    const submission: Submission = {
      clientId,
      delegatedTurns: new Map(),
      delivery: { stage: "preparing" },
      previousTurnId: previous?.[1].turnId,
      transcript: new LiveTranscript(mode),
      ...(permissions === "ask" && { approvalItems: new Map(), approvals: new Map() }),
    };
    this.options.conversation.registerSubmission(
      submission,
      {
        ...currentOrigin(),
        error: nullable(),
        messages: [{ clientId, id: clientId, kind: "user", text: userText, ...(mode !== "implementing" && { images: input.images }) }],
        threadId: nullable(threadId),
        turnId: nullable(),
        ...(attempt && { ashtray: attempt }),
      },
      previous?.[0],
    );
    return submission;
  }

  private publishFreshChat(threadId: string, { input, clientId, attempt, discussion, permissions }: DeepReadonly<Context>): void {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (!fresh) {
      return;
    }
    const { text, effort } = input;
    fresh.chat = {
      ...fresh.chat,
      preview: (text.trim() || (input.images?.[0]?.name ?? "")).slice(0, PREVIEW_LENGTH),
      ...(discussion && { draftDiscussion: { draftName: discussion.draftName, type: discussion.type } }),
      ...(hasText(effort) && { reasoningEffort: effort }),
      ...((Boolean(input.permissions) || Boolean(attempt)) && { permissions }),
    };
    this.options.conversation.patchGeneration(clientId, { chat: fresh.chat, threadId });
    this.options.conversation.historyChanged(threadId);
  }

  private ashtrayStorage(): NonNullable<Options["settings"]["ashtray"]> {
    const storage = this.options.settings.ashtray;
    if (!storage) { throw new Error("Ashtray saving is unavailable."); }
    return storage;
  }

  private async recordApproval({ input: { threadId }, attempt, clientId, permissions }: DeepReadonly<Context>): Promise<void> {
    if (!hasText(threadId) || !attempt?.draft) { throw new Error("This chat has no saved Ashtray draft to approve."); }
    const stored = {
      ...attempt, approvedDraftName: attempt.draft.name,
      implementationClientIds: [...(attempt.implementationClientIds ?? []), clientId], permissions,
    };
    if (!await this.ashtrayStorage().replace(threadId, attempt, stored)) {
      throw new Error("The draft changed. Review the current draft before approving.");
    }
    this.options.retainRevisionActivity(threadId);
    this.publishApproved(threadId, clientId, stored);
  }

  private publishApproved(threadId: string, clientId: string, stored: DeepReadonly<AshtrayChat>): void {
    this.options.ashtrayApprovals.forget(threadId);
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      fresh.chat = { ...fresh.chat, approved: true };
    }
    this.options.conversation.patchGeneration(clientId, { ashtray: stored, ...(fresh && { chat: fresh.chat }) });
    this.options.conversation.historyChanged(threadId);
  }

  private async dispatchImplementation(
    threadId: string,
    { clientId, folder, ciScope: scope }: DeepReadonly<Context>,
    dispatch: (worktree?: string) => Promise<SubmissionReply>,
  ): Promise<SubmissionReply> {
    if (!scope) {
      return dispatch();
    }
    const { managedCi } = this.options.settings;
    if (!managedCi || !folder) {
      throw new Error("Managed CI needs a project folder.");
    }
    return managedCi.begin({ clientId, cwd: folder.path, scope, threadId }, dispatch);
  }

  private failSubmission(submission: Submission, error: unknown, managed: boolean): void {
    const { conversation } = this.options;
    if (error instanceof CodexConnectionError) {
      conversation.markDisconnected(submission);
      return;
    }
    const current = conversation.getGeneration(submission.clientId);
    if (!current) {
      return;
    }
    const settled = conversation.transition(submission, "startFailed", {
      approvals: optional(),
      ...(submission.delivery.stage !== "cancelingPreparation" && { error: errorMessage(error) }),
      messages: current.messages.map((message: DeepReadonly<Message>) => settleActivity(message, "interrupted")),
    });
    if (settled && hasText(current.threadId) && managed) {
      this.options.settings.managedCi?.finish(current.threadId, submission.clientId, false);
    }
  }
}

export { TurnSubmission, errorMessage };
