import type { ConversationState } from "./conversation-state";
import type { Message } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import { ASHTRAY_APPROVAL_LABEL, LiveTranscript, displayMessage } from "./transcript";
import type { AppState, AshtrayChat, Generation, PermissionMode, ProjectFolder } from "#src/shared/rpc";
import type { CodexServiceOptions, FreshChat, Params, Submission } from "./service-types";
import type { CodexTransport, Methods } from "./transport";
import {
  ashtrayApprovalPrompt,
  ashtrayImplementationInstructions,
  ashtrayManagedImplementationInstructions,
  ashtrayOutputSchema,
  finalDraftText,
} from "./ashtray";
import { checkProjectPath, verifyProjectCwd } from "./projects";
import type { ChatHistory } from "./chat-history";
import { CodexConnectionError } from "./connection-error";
import type { CodexProjects } from "./projects";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import type { SandboxPolicy } from "./generated/v2/SandboxPolicy";
import type { Turn } from "./generated/v2/Turn";
import type { TurnStartResponse } from "./generated/v2/TurnStartResponse";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { realpath } from "node:fs/promises";
import { settleActivity } from "./activity";

interface Options {
  readonly conversation: ConversationState;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "managedCi" | "readAshtrayGuidelines">;
  readonly transport: CodexTransport;
  readonly history: Pick<ChatHistory, "completedDraftTurn" | "findClientTurn" | "resumeIdle" | "startEmpty">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly completeDraft: (threadId: string, attempt: DeepReadonly<AshtrayChat>, output: string | undefined) => Promise<AshtrayChat>;
  readonly handleTurn: (threadId: string, turn: Turn) => Promise<void>;
}

const PREVIEW_LENGTH = 200;

type TurnInput = Params<"send">;
type ApprovalInput = Params<"approveAshtrayDraft">;
type OutputSchema = Methods["turn/start"][0]["outputSchema"];
type TurnMode = ConstructorParameters<typeof LiveTranscript>[0];
interface Context {
  readonly input: TurnInput;
  readonly clientId: string;
  readonly folder: ProjectFolder | undefined;
  readonly cwd: string;
  readonly mode: TurnMode;
  readonly attempt: AshtrayChat | undefined;
  readonly permissions: PermissionMode;
  readonly ciScope: ManagedCiScope | undefined;
}

const errorMessage = (error: unknown): string => 
  { if (error instanceof Error) { return error.message; } return "Codex could not complete the operation."; }
;

const sandboxPolicyFor = (permissions: PermissionMode, cwd: string): SandboxPolicy => {
  if (permissions === "full-access") {
    return { type: "dangerFullAccess" };
  }
  if (permissions === "ask") {
    return {
      excludeSlashTmp: false,
      excludeTmpdirEnvVar: false,
      networkAccess: false,
      type: "workspaceWrite",
      writableRoots: [cwd],
    };
  }
  return { networkAccess: false, type: "readOnly" };
};

const draftAttempt = (
  ashtray: DeepReadonly<AshtrayChat | undefined>,
  clientId: string,
  permissions: PermissionMode,
): AshtrayChat | undefined => {
  if (ashtray?.draft) {
    return { ...ashtray, implementationClientIds: [...(ashtray.implementationClientIds ?? []), clientId], permissions };
  }
  if (ashtray) { return { clientId, draft: null, permissions }; } return undefined;
};

const implementationPermissions = (ashtray: DeepReadonly<AshtrayChat>, selected: PermissionMode | undefined): PermissionMode => {
  const permissions = selected ?? ashtray.permissions;
  if (permissions !== "ask" && permissions !== "full-access") {
    throw new Error("Choose Ask for Approval or Full Access to implement this draft.");
  }
  return permissions;
};

class TurnSubmission {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    this.options = options;
  }

  public async sendMessage(input: DeepReadonly<TurnInput>): Promise<{ threadId: string }> {
    const { threadId, projectId, text, type } = input;
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before sending a message.");
    }
    if (!text.trim()) {
      throw new Error("Enter a message.");
    }
    const previous = hasText(threadId) ? await this.options.settings.ashtray?.read(threadId) : null;
    const drafting = hasText(threadId) ? Boolean(previous) : type === "ashtray";
    if (hasText(threadId) && type && drafting !== (type === "ashtray")) {
      throw new Error("A saved chat keeps its chat type.");
    }
    if (drafting && !this.options.settings.ashtray) {
      throw new Error("Ashtray drafting is unavailable.");
    }
    if (isDefined(projectId) && hasText(threadId)) {
      throw new Error("Choose a project folder when starting a new chat.");
    }
    if (hasText(threadId)) {
      await this.checkDraftCanContinue(threadId, previous);
    }
    const fresh = hasText(threadId) ? this.options.conversation.fresh.get(threadId) : undefined;
    let assignment: string | null | undefined = projectId;
    if (fresh) {
      assignment = fresh.chat.projectId;
    } else if (hasText(threadId)) {
      const { thread } = await this.options.transport.request("thread/read", { threadId });
      assignment = thread.projectId;
    }
    return this.submitTurn({ ...input, projectId: assignment ?? undefined }, drafting ? { draft: null } : undefined);
  }

  public async approveAshtrayDraft({
    threadId,
    draftName,
    permissions,
    comments,
    ciScope,
  }: DeepReadonly<ApprovalInput>): Promise<{ threadId: string }> {
    if (this.options.conversation.snapshot.account !== "signedIn") {
      throw new Error("Sign in before approving the draft.");
    }
    const ashtray = await this.options.settings.ashtray?.read(threadId);
    if (!ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("This chat has no saved Ashtray draft to approve.");
    }
    if (ashtray.draft.name !== draftName) {
      throw new Error("The draft changed. Review the current draft before approving.");
    }
    const selectedPermissions = implementationPermissions(ashtray, permissions);
    await this.checkPreviousImplementation(threadId, ashtray);
    const [{ thread }, turn] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.history.completedDraftTurn(threadId, ashtray.clientId),
    ]);
    const request = turn?.items.find((item) => item.type === "userMessage" && item.clientId === ashtray.clientId);
    const original = request && displayMessage(request)?.text;
    if (!hasText(original?.trim())) {
      throw new Error("Could not find the original Ashtray request.");
    }
    if (ciScope && (!hasText(thread.projectId) || !this.options.settings.managedCi)) {
      throw new Error("Select a project folder with a Telete workflow.");
    }
    return this.submitTurn(
      {
        effort: thread.reasoningEffort ?? undefined,
        model: thread.model ?? undefined,
        permissions: selectedPermissions,
        projectId: thread.projectId ?? undefined,
        text: ashtrayApprovalPrompt(original, ashtray.draft, comments, Boolean(ciScope)),
        threadId,
      },
      ashtray,
      ciScope,
    );
  }

  private async checkDraftCanContinue(threadId: string, stored: DeepReadonly<AshtrayChat | null | undefined>): Promise<void> {
    let previous = stored;
    if (hasText(previous?.clientId) && !previous.draft && !hasText(previous.error) && !this.options.conversation.fresh.has(threadId)) {
      const turn = await this.options.history.completedDraftTurn(threadId, previous.clientId);
      if (turn) {
        previous = await this.options.completeDraft(threadId, previous, finalDraftText(turn.items));
        this.options.conversation.historyChanged(threadId);
      }
    }
    if (previous?.draft) {
      throw new Error("This chat already has a saved Ashtray draft.");
    }
    if (previous?.canRetrySave === true) {
      throw new Error("Retry saving this chat’s Ashtray draft.");
    }
    if (this.options.draftSaves.has(threadId)) {
      throw new Error("Wait for the Ashtray draft to save.");
    }
  }

  private async checkPreviousImplementation(threadId: string, ashtray: DeepReadonly<AshtrayChat>): Promise<void> {
    const latest = ashtray.implementationClientIds?.at(-1);
    if (!hasText(latest)) {
      return;
    }
    const previous = await this.options.history.findClientTurn(threadId, latest);
    // Older versions could complete an implementation turn with Read-only access.
    if (previous?.status === "completed" && (ashtray.permissions === "ask" || ashtray.permissions === "full-access")) {
      throw new Error("This draft already has a completed implementation run.");
    }
    if (previous?.status === "inProgress") {
      throw new Error("This Ashtray draft is already being implemented.");
    }
  }

  private async submitTurn(
    input: DeepReadonly<TurnInput>,
    ashtray?: DeepReadonly<AshtrayChat>,
    ciScope?: DeepReadonly<ManagedCiScope>,
  ): Promise<{ threadId: string }> {
    const { projectId, clientId = crypto.randomUUID() } = input;
    const folder = hasText(projectId) ? await this.options.projects.requireFolder(projectId) : undefined;
    if (Object.hasOwn(this.options.conversation.snapshot.generations, clientId)) {
      throw new Error("This message was already submitted.");
    }
    const permissions = input.permissions ?? "read-only";
    const mode = ashtray?.draft ? "implementing" : (ashtray ? "drafting" : "chat");
    const context: Context = {
      attempt: draftAttempt(ashtray, clientId, permissions),
      ciScope,
      clientId,
      cwd: folder?.path ?? this.options.settings.cwd,
      folder,
      input,
      mode,
      permissions,
    };
    const submission = this.trackSubmission(context);
    let worktree: string | undefined;
    try {
      const { threadId, collaborationMode } = await this.prepareThread(context);
      this.publishFreshChat(threadId, context);
      if (folder) {
        await checkProjectPath(folder.path);
      }
      const outputSchema =
        mode === "drafting" ? ashtrayOutputSchema(await this.options.settings.readAshtrayGuidelines?.()) : undefined;
      if (context.attempt) {
        await this.storeDraftAttempt(threadId, context.attempt);
      } else if (input.permissions) {
        await this.options.settings.chatPermissions?.write(threadId, input.permissions);
      }
      if (ciScope) {
        worktree = await this.beginManagedImplementation(threadId, clientId, folder, ciScope);
      }
      if (this.options.conversation.getGeneration(clientId)?.phase === "stopping") {
        this.cancelBeforeDispatch(threadId, clientId, worktree);
        return { threadId };
      }
      submission.turnRequested = true;
      const { turn } = await this.dispatch(threadId, context, collaborationMode, worktree, outputSchema);
      if (this.options.conversation.submissions.get(clientId) === submission) {
        await this.options.handleTurn(threadId, turn);
      }
      return { threadId };
    } catch (error) {
      this.failSubmission(submission, error, Boolean(worktree));
      throw error;
    }
  }

  private trackSubmission({ input, clientId, mode, attempt, permissions }: DeepReadonly<Context>): Submission {
    const { threadId, text } = input;
    const previous = hasText(threadId) ? this.options.conversation.findGeneration(threadId) : undefined;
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
        error: null,
        messages: [
          { clientId, id: clientId, kind: "user", text: mode === "implementing" ? ASHTRAY_APPROVAL_LABEL : text },
        ],
        phase: "sending",
        threadId: threadId ?? null,
        turnId: null,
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
      return { threadId: await this.options.history.startEmpty(model, mode === "drafting", folder) };
    }
    const fresh = this.options.conversation.fresh.get(threadId);
    const current = fresh ?? (await this.options.history.resumeIdle(threadId, cwd, mode === "drafting"));
    if ((current.chat.projectId ?? null) !== (folder?.id ?? null)) {
      throw new Error("This chat’s project changed. Reopen the chat and try again.");
    }
    if (folder) {
      verifyProjectCwd(current.cwd, folder);
    } else if (fresh && current.cwd !== cwd && current.cwd !== (await realpath(cwd))) {
      throw new Error("Codex could not use the default working directory. Start a new chat to try again.");
    }
    if (mode !== "implementing") {
      return { threadId };
    }
    const effectiveModel = model ?? current.chat.model;
    if (!hasText(effectiveModel)) {
      throw new Error("Codex could not determine the draft's model.");
    }
    // Resume leaves historical developer instructions in the conversation.
    const collaborationMode: CollaborationMode = {
      mode: "default",
      settings: {
        developer_instructions: ciScope ? ashtrayManagedImplementationInstructions : ashtrayImplementationInstructions,
        model: effectiveModel,
        reasoning_effort: effort ?? current.chat.reasoningEffort,
      },
    };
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
      preview: text.trim().slice(0, PREVIEW_LENGTH),
      ...(hasText(effort) && { reasoningEffort: effort }),
      ...((input.permissions || attempt) && { permissions }),
    };
    this.options.conversation.patchGeneration(clientId, { chat: fresh.chat, threadId });
    this.options.conversation.historyChanged(threadId);
  }

  private async storeDraftAttempt(threadId: string, attempt: DeepReadonly<AshtrayChat>): Promise<void> {
    const storage = this.options.settings.ashtray;
    if (!storage) {
      throw new Error("Ashtray drafting is unavailable.");
    }
    await storage.write(threadId, attempt);
  }

  private async beginManagedImplementation(
    threadId: string,
    clientId: string,
    folder: DeepReadonly<ProjectFolder | undefined>,
    scope: DeepReadonly<ManagedCiScope>,
  ): Promise<string> {
    const { managedCi } = this.options.settings;
    if (!managedCi || !folder) {
      throw new Error("Managed CI needs a project folder.");
    }
    const { worktree } = await managedCi.begin(threadId, clientId, folder.path, scope);
    return worktree;
  }

  private cancelBeforeDispatch(threadId: string, clientId: string, worktree: string | undefined): void {
    if (hasText(worktree)) {
      this.options.settings.managedCi?.finish(threadId, clientId, false);
    }
    this.options.conversation.patchGeneration(clientId, { phase: "interrupted" });
    this.options.conversation.submissions.delete(clientId);
  }

  private  async dispatch(
    threadId: string,
    { input, clientId, cwd, permissions }: DeepReadonly<Context>,
    collaborationMode: DeepReadonly<CollaborationMode> | undefined,
    worktree: string | undefined,
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Pass the pinned recursive JSON schema through to the transport.
    outputSchema: OutputSchema,
  ): Promise<TurnStartResponse> {
    const ask = permissions === "ask";
    return this.options.transport.request("turn/start", {
      approvalPolicy: ask ? "on-request" : "never",
      approvalsReviewer: ask ? "user" : undefined,
      clientUserMessageId: clientId,
      collaborationMode,
      cwd: worktree,
      effort: collaborationMode ? undefined : input.effort,
      input: [{ text: input.text, text_elements: [], type: "text" }],
      model: collaborationMode || !hasText(input.threadId) ? undefined : input.model,
      outputSchema,
      sandboxPolicy: sandboxPolicyFor(permissions, worktree ?? cwd),
      summary: "auto",
      threadId,
    });
  }

  private failSubmission(submission: Submission, error: unknown, managed: boolean): void {
    const { clientId } = submission;
    const current = this.options.conversation.getGeneration(clientId);
    if (!current || this.options.conversation.submissions.get(clientId) !== submission) {
      return;
    }
    const phase = error instanceof CodexConnectionError ? "unknown" : "failed";
    this.options.conversation.patchGeneration(clientId, {
      approvals: undefined,
      error: phase === "unknown" ? "Delivery is uncertain. Reconnect to check saved history." : errorMessage(error),
      messages: current.messages.map((message: DeepReadonly<Message>) => settleActivity(message, "interrupted")),
      phase,
    });
    if (phase === "failed") {
      this.options.conversation.submissions.delete(clientId);
      if (hasText(current.threadId) && managed) {
        this.options.settings.managedCi?.finish(current.threadId, clientId, false);
      }
    }
  }
}

export { TurnSubmission, errorMessage };
