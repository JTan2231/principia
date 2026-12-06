import { ASHTRAY_APPROVAL_LABEL, LiveTranscript } from "./transcript";
import type { AshtrayChat, Message, ProjectFolder } from "#src/shared/rpc";
import type { Context, TurnMode } from "./submission-context";
import type { Params, Submission } from "./service-types";
import { draftAttempt, submissionMode, verifyAssignment } from "./submission-context";
import { implementationMode, startParams } from "./turn-start";
import { nullable, optional } from "./protocol-fields";
import { CodexConnectionError } from "./connection-error";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Dispatch } from "./turn-start";
import type { Options } from "./turn-options";
import type { Request } from "./turn-requests";
import { TurnRequests } from "./turn-requests";
import { ashtrayOutputSchema } from "./ashtray";
import { checkProjectPath } from "./projects";
import { hasText } from "#src/shared/text";
import { settleActivity } from "./activity-message";

const PREVIEW_LENGTH = 200;

type TurnInput = Params<"send">;
type ApprovalInput = Params<"approveAshtrayDraft">;
const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Codex could not complete the operation.";
};

const failure = (error: unknown): { phase: "failed" | "unknown"; error: string } => {
  if (error instanceof CodexConnectionError) {
    return { error: "Delivery is uncertain. Reconnect to check saved history.", phase: "unknown" };
  }
  return { error: errorMessage(error), phase: "failed" };
};

class TurnSubmission {
  private readonly options: Options;
  private readonly requests: TurnRequests;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    this.options = options;
    this.requests = new TurnRequests(options);
  }

  public async sendMessage(input: TurnInput): Promise<{ threadId: string }> {
    return this.submitTurn(await this.requests.message(input));
  }

  public async approveAshtrayDraft(input: ApprovalInput): Promise<{ threadId: string }> {
    return this.submitTurn(await this.requests.approval(input));
  }

  private async context({ input, ashtray, ciScope, imageInputs }: DeepReadonly<Request>): Promise<Context> {
    const { projectId, clientId = crypto.randomUUID() } = input;
    const folder = await this.requireFolder(projectId);
    const permissions = input.permissions ?? "read-only";
    return {
      attempt: draftAttempt(ashtray, clientId, permissions),
      ciScope,
      clientId,
      cwd: folder?.path ?? this.options.settings.cwd,
      folder,
      imageInputs,
      input,
      mode: submissionMode(ashtray),
      permissions,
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
    this.checkDuplicate(context.clientId);
    const submission = this.trackSubmission(context);
    const managed: { worktree?: string } = {};
    try {
      const prepared = await this.prepare(context);
      managed.worktree = await this.beginManagedImplementation(prepared.threadId, context);
      return await this.dispatch(submission, context, { ...prepared, ...managed });
    } catch (error) {
      this.failSubmission(submission, error, Boolean(managed.worktree));
      throw error;
    }
  }

  private async prepare(context: DeepReadonly<Context>): Promise<Dispatch> {
    const thread = await this.prepareThread(context);
    this.publishFreshChat(thread.threadId, context);
    const outputSchema = await this.prepareDispatch(thread.threadId, context);
    return { ...thread, imageInputs: context.imageInputs, outputSchema };
  }

  private async prepareDispatch(
    threadId: string,
    { clientId, attempt, folder, mode, input }: DeepReadonly<Context>,
  ): Promise<Dispatch["outputSchema"]> {
    if (folder) {
      await checkProjectPath(folder.path);
    }
    const outputSchema = await this.outputSchema(mode);
    if (attempt) {
      await this.storeDraftAttempt(threadId, clientId, attempt);
    } else if (input.permissions) {
      await this.options.settings.chatPermissions?.write(threadId, input.permissions);
    }
    return outputSchema;
  }

  private async outputSchema(mode: TurnMode): Promise<Dispatch["outputSchema"]> {
    if (mode === "drafting") {
      return ashtrayOutputSchema(await this.options.settings.readAshtrayGuidelines?.());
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
      interruptSent: false,
      previousTurnId: previous?.[1].turnId,
      transcript: new LiveTranscript(mode),
      turnRequested: false,
      ...(permissions === "ask" && { approvalItems: new Map(), approvals: new Map() }),
    };
    this.options.conversation.registerSubmission(
      submission,
      {
        error: nullable(),
        messages: [{ clientId, id: clientId, kind: "user", text: userText, ...(mode !== "implementing" && { images: input.images }) }],
        phase: "sending",
        threadId: nullable(threadId),
        turnId: nullable(),
        ...(attempt && { ashtray: attempt }),
      },
      previous?.[0],
    );
    return submission;
  }

  private async prepareThread({
    input,
    folder,
    cwd,
    mode,
    ciScope,
  }: DeepReadonly<Context>): Promise<{ threadId: string; collaborationMode?: CollaborationMode }> {
    const { threadId, model, effort } = input;
    if (!hasText(threadId)) {
      return { threadId: await this.options.history.startEmpty({ ashtray: mode === "drafting", folder, model }) };
    }
    const fresh = this.options.conversation.fresh.get(threadId);
    const current = fresh ?? (await this.options.history.resumeIdle(threadId, cwd, mode === "drafting"));
    await verifyAssignment({ cwd, folder, fresh: Boolean(fresh) }, current);
    if (mode !== "implementing") {
      return { threadId };
    }
    const collaborationMode = implementationMode(model ?? current.chat.model, effort ?? current.chat.reasoningEffort, Boolean(ciScope));
    return { collaborationMode, threadId };
  }

  private publishFreshChat(threadId: string, { input, clientId, attempt, permissions }: DeepReadonly<Context>): void {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (!fresh) {
      return;
    }
    const { text, effort } = input;
    fresh.chat = {
      ...fresh.chat,
      preview: (text.trim() || (input.images?.[0]?.name ?? "")).slice(0, PREVIEW_LENGTH),
      ...(hasText(effort) && { reasoningEffort: effort }),
      ...((Boolean(input.permissions) || Boolean(attempt)) && { permissions }),
    };
    this.options.conversation.patchGeneration(clientId, { chat: fresh.chat, threadId });
    this.options.conversation.historyChanged(threadId);
  }

  private async storeDraftAttempt(threadId: string, clientId: string, attempt: DeepReadonly<AshtrayChat>): Promise<void> {
    const storage = this.options.settings.ashtray;
    if (!storage) {
      throw new Error("Ashtray drafting is unavailable.");
    }
    if (!attempt.draft) {
      await storage.write(threadId, attempt);
      return;
    }
    const stored = { ...attempt, approvedDraftName: attempt.draft.name };
    await storage.write(threadId, stored);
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

  private async beginManagedImplementation(
    threadId: string,
    { clientId, folder, ciScope: scope }: DeepReadonly<Context>,
  ): Promise<string | undefined> {
    if (!scope) {
      return optional();
    }
    const { managedCi } = this.options.settings;
    if (!managedCi || !folder) {
      throw new Error("Managed CI needs a project folder.");
    }
    const { worktree } = await managedCi.begin({ clientId, cwd: folder.path, scope, threadId });
    return worktree;
  }

  private cancelBeforeDispatch(threadId: string, clientId: string, worktree: string | undefined): void {
    if (hasText(worktree)) {
      this.options.settings.managedCi?.finish(threadId, clientId, false);
    }
    this.options.conversation.patchGeneration(clientId, { phase: "interrupted" });
    this.options.conversation.submissions.delete(clientId);
  }

  private async dispatch(
    submission: Submission,
    context: DeepReadonly<Context>,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Pass the recursive output schema through to the transport.
    options: Dispatch,
  ): Promise<{ threadId: string }> {
    const { threadId, worktree } = options;
    if (this.options.conversation.getGeneration(context.clientId)?.phase === "stopping") {
      this.cancelBeforeDispatch(threadId, context.clientId, worktree);
      return { threadId };
    }
    submission.transcript = new LiveTranscript(context.mode, this.options.settings.images.projector(threadId, worktree ?? context.cwd));
    submission.turnRequested = true;
    const { turn } = await this.options.transport.request("turn/start", startParams(context, options));
    if (this.options.conversation.submissions.get(context.clientId) === submission) {
      await this.options.handleTurn(threadId, turn);
    }
    return { threadId };
  }

  private failSubmission(submission: Submission, error: unknown, managed: boolean): void {
    const { clientId } = submission;
    const current = this.options.conversation.getGeneration(clientId);
    if (!current || this.options.conversation.submissions.get(clientId) !== submission) {
      return;
    }
    const result = failure(error);
    this.options.conversation.patchGeneration(clientId, {
      approvals: optional(),
      ...result,
      messages: current.messages.map((message: DeepReadonly<Message>) => settleActivity(message, "interrupted")),
    });
    if (result.phase === "failed") {
      this.options.conversation.submissions.delete(clientId);
      if (hasText(current.threadId) && managed) {
        this.options.settings.managedCi?.finish(current.threadId, clientId, false);
      }
    }
  }
}

export { TurnSubmission, errorMessage };
