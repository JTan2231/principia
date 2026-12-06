import { realpath } from "node:fs/promises";
import type { ManagedCiScope } from "../shared/managed-ci";
import type { AppState, AshtrayChat, Generation, PermissionMode, ProjectFolder } from "../shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import { settleActivity } from "./activity";
import {
  ashtrayApprovalPrompt,
  ashtrayImplementationInstructions,
  ashtrayManagedImplementationInstructions,
  ashtrayOutputSchema,
  finalDraftText,
} from "./ashtray";
import type { ChatHistory } from "./chat-history";
import { CodexConnectionError } from "./connection-error";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { SandboxPolicy } from "./generated/v2/SandboxPolicy";
import type { Turn } from "./generated/v2/Turn";
import { checkProjectPath, verifyProjectCwd } from "./projects";
import type { CodexProjects } from "./projects";
import type { CodexServiceOptions, FreshChat, Params, Submission } from "./service-types";
import { ASHTRAY_APPROVAL_LABEL, displayMessage, LiveTranscript } from "./transcript";
import type { CodexTransport, Methods } from "./transport";

type Options = {
  settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "managedCi" | "readAshtrayGuidelines">;
  transport: CodexTransport;
  history: Pick<ChatHistory, "completedDraftTurn" | "findClientTurn" | "resumeIdle" | "startEmpty">;
  projects: Pick<CodexProjects, "requireFolder">;
  fresh: ReadonlyMap<string, FreshChat>;
  draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  submissions: Map<string, Submission>;
  ashtrayApprovals: Pick<AshtrayApprovals, "forget">;
  state(): Readonly<AppState>;
  getGeneration(clientId: string): Generation | undefined;
  findGeneration(threadId: string): [string, Generation] | undefined;
  registerSubmission(submission: Submission, generation: Generation, previousClientId: string | undefined): void;
  patchGeneration(clientId: string, change: Partial<Generation>): void;
  historyChanged(threadId: string): void;
  completeDraft(threadId: string, attempt: AshtrayChat, output: string | undefined): Promise<AshtrayChat>;
  handleTurn(threadId: string, turn: Turn): Promise<void>;
};

type TurnInput = Params<"send">;
type ApprovalInput = Params<"approveAshtrayDraft">;
type OutputSchema = Methods["turn/start"][0]["outputSchema"];
type TurnMode = ConstructorParameters<typeof LiveTranscript>[0];
type Context = {
  input: TurnInput;
  clientId: string;
  folder: ProjectFolder | undefined;
  cwd: string;
  mode: TurnMode;
  attempt: AshtrayChat | undefined;
  permissions: PermissionMode;
  ciScope: ManagedCiScope | undefined;
};

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Codex could not complete the operation.";
}

function sandboxPolicyFor(permissions: PermissionMode, cwd: string): SandboxPolicy {
  if (permissions === "full-access") return { type: "dangerFullAccess" };
  if (permissions === "ask") {
    return {
      type: "workspaceWrite",
      writableRoots: [cwd],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    };
  }
  return { type: "readOnly", networkAccess: false };
}

function draftAttempt(ashtray: AshtrayChat | undefined, clientId: string, permissions: PermissionMode): AshtrayChat | undefined {
  if (ashtray?.draft) {
    return { ...ashtray, permissions, implementationClientIds: [...(ashtray.implementationClientIds ?? []), clientId] };
  }
  return ashtray ? { draft: null, clientId, permissions } : undefined;
}

function implementationPermissions(ashtray: AshtrayChat, selected: PermissionMode | undefined) {
  const permissions = selected ?? ashtray.permissions;
  if (permissions !== "ask" && permissions !== "full-access") {
    throw new Error("Choose Ask for Approval or Full Access to implement this draft.");
  }
  return permissions;
}

export class TurnSubmission {
  constructor(private readonly options: Options) {}

  async sendMessage(input: TurnInput) {
    const { threadId, projectId, text, type } = input;
    if (this.options.state().account !== "signedIn") throw new Error("Sign in before sending a message.");
    if (!text.trim()) throw new Error("Enter a message.");
    const previous = threadId ? await this.options.settings.ashtray?.read(threadId) : null;
    const drafting = threadId ? Boolean(previous) : type === "ashtray";
    if (threadId && type && drafting !== (type === "ashtray")) throw new Error("A saved chat keeps its chat type.");
    if (drafting && !this.options.settings.ashtray) throw new Error("Ashtray drafting is unavailable.");
    if (projectId !== undefined && threadId) {
      throw new Error("Choose a project folder when starting a new chat.");
    }
    if (threadId) await this.checkDraftCanContinue(threadId, previous);
    const fresh = threadId ? this.options.fresh.get(threadId) : undefined;
    let assignment: string | null | undefined = projectId;
    if (fresh) assignment = fresh.chat.projectId;
    else if (threadId) assignment = (await this.options.transport.request("thread/read", { threadId })).thread.projectId;
    return this.submitTurn({ ...input, projectId: assignment ?? undefined }, drafting ? { draft: null } : undefined);
  }

  async approveAshtrayDraft({ threadId, draftName, permissions, comments, ciScope }: ApprovalInput) {
    if (this.options.state().account !== "signedIn") throw new Error("Sign in before approving the draft.");
    const ashtray = await this.options.settings.ashtray?.read(threadId);
    if (!ashtray?.draft || !ashtray.clientId) throw new Error("This chat has no saved Ashtray draft to approve.");
    if (ashtray.draft.name !== draftName) throw new Error("The draft changed. Review the current draft before approving.");
    const selectedPermissions = implementationPermissions(ashtray, permissions);
    await this.checkPreviousImplementation(threadId, ashtray);
    const [{ thread }, turn] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.history.completedDraftTurn(threadId, ashtray.clientId),
    ]);
    const request = turn?.items.find(item => item.type === "userMessage" && item.clientId === ashtray.clientId);
    const original = request && displayMessage(request)?.text;
    if (!original?.trim()) throw new Error("Could not find the original Ashtray request.");
    if (ciScope && (!thread.projectId || !this.options.settings.managedCi)) {
      throw new Error("Select a project folder with a Telete workflow.");
    }
    return this.submitTurn({
      threadId, projectId: thread.projectId ?? undefined,
      text: ashtrayApprovalPrompt(original, ashtray.draft, comments, Boolean(ciScope)),
      model: thread.model ?? undefined, effort: thread.reasoningEffort ?? undefined,
      permissions: selectedPermissions,
    }, ashtray, ciScope);
  }

  private async checkDraftCanContinue(threadId: string, stored: AshtrayChat | null | undefined) {
    let previous = stored;
    if (previous?.clientId && !previous.draft && !previous.error && !this.options.fresh.has(threadId)) {
      const turn = await this.options.history.completedDraftTurn(threadId, previous.clientId);
      if (turn) {
        previous = await this.options.completeDraft(threadId, previous, finalDraftText(turn.items));
        this.options.historyChanged(threadId);
      }
    }
    if (previous?.draft) throw new Error("This chat already has a saved Ashtray draft.");
    if (previous?.canRetrySave === true) throw new Error("Retry saving this chat’s Ashtray draft.");
    if (this.options.draftSaves.has(threadId)) throw new Error("Wait for the Ashtray draft to save.");
  }

  private async checkPreviousImplementation(threadId: string, ashtray: AshtrayChat): Promise<void> {
    const latest = ashtray.implementationClientIds?.at(-1);
    if (!latest) return;
    const previous = await this.options.history.findClientTurn(threadId, latest);
    // Older versions could complete an implementation turn with Read-only access.
    if (previous?.status === "completed" && (ashtray.permissions === "ask" || ashtray.permissions === "full-access")) {
      throw new Error("This draft already has a completed implementation run.");
    }
    if (previous?.status === "inProgress") throw new Error("This Ashtray draft is already being implemented.");
  }

  private async submitTurn(input: TurnInput, ashtray?: AshtrayChat, ciScope?: ManagedCiScope) {
    const { projectId, clientId = crypto.randomUUID() } = input;
    const folder = projectId ? await this.options.projects.requireFolder(projectId) : undefined;
    if (Object.hasOwn(this.options.state().generations, clientId)) throw new Error("This message was already submitted.");
    const permissions = input.permissions ?? "read-only";
    const mode = ashtray?.draft ? "implementing" : ashtray ? "drafting" : "chat";
    const context: Context = {
      input, clientId, folder, cwd: folder?.path ?? this.options.settings.cwd,
      mode, attempt: draftAttempt(ashtray, clientId, permissions), permissions, ciScope,
    };
    const submission = this.trackSubmission(context);
    let worktree: string | undefined;
    try {
      const { threadId, collaborationMode } = await this.prepareThread(context);
      this.publishFreshChat(threadId, context);
      if (folder) await checkProjectPath(folder.path);
      const outputSchema = mode === "drafting" ? ashtrayOutputSchema(await this.options.settings.readAshtrayGuidelines?.()) : undefined;
      if (context.attempt) await this.storeDraftAttempt(threadId, context.clientId, context.attempt);
      else if (input.permissions) await this.options.settings.chatPermissions?.write(threadId, input.permissions);
      if (ciScope) worktree = await this.beginManagedImplementation(threadId, clientId, folder, ciScope);
      if (this.options.getGeneration(clientId)?.phase === "stopping") {
        this.cancelBeforeDispatch(threadId, clientId, worktree);
        return { threadId };
      }
      submission.turnRequested = true;
      const { turn } = await this.dispatch(threadId, context, collaborationMode, worktree, outputSchema);
      if (this.options.submissions.get(clientId) === submission) await this.options.handleTurn(threadId, turn);
      return { threadId };
    } catch (error) {
      this.failSubmission(submission, error, Boolean(worktree));
      throw error;
    }
  }

  private trackSubmission({ input, clientId, mode, attempt, permissions }: Context): Submission {
    const { threadId, text } = input;
    const previous = threadId ? this.options.findGeneration(threadId) : undefined;
    const submission: Submission = {
      clientId, turnRequested: false, interruptSent: false, delegatedTurns: new Map(),
      transcript: new LiveTranscript(mode),
      previousTurnId: previous?.[1].turnId,
      ...(permissions === "ask" ? { approvalItems: new Map(), approvals: new Map() } : {}),
    };
    this.options.registerSubmission(submission, {
      threadId: threadId ?? null,
      turnId: null,
      phase: "sending",
      messages: [{ id: clientId, clientId, kind: "user", text: mode === "implementing" ? ASHTRAY_APPROVAL_LABEL : text }],
      error: null,
      ...(attempt ? { ashtray: attempt } : {}),
    }, previous?.[0]);
    return submission;
  }

  private async prepareThread({ input, folder, cwd, mode, ciScope }: Context) {
    const { threadId, model, effort } = input;
    if (!threadId) {
      return { threadId: await this.options.history.startEmpty(model, mode === "drafting", folder) };
    }
    const fresh = this.options.fresh.get(threadId);
    const current = fresh ?? await this.options.history.resumeIdle(threadId, cwd, mode === "drafting");
    if ((current.chat.projectId ?? null) !== (folder?.id ?? null)) {
      throw new Error("This chat’s project changed. Reopen the chat and try again.");
    }
    if (folder) {
      verifyProjectCwd(current.cwd, folder);
    } else if (fresh && current.cwd !== cwd && current.cwd !== await realpath(cwd)) {
      throw new Error("Codex could not use the default working directory. Start a new chat to try again.");
    }
    if (mode !== "implementing") return { threadId };
    const effectiveModel = model ?? current.chat.model;
    if (!effectiveModel) throw new Error("Codex could not determine the draft's model.");
    // Resume leaves historical developer instructions in the conversation.
    const collaborationMode: CollaborationMode = { mode: "default", settings: {
      model: effectiveModel,
      reasoning_effort: effort ?? current.chat.reasoningEffort,
      developer_instructions: ciScope ? ashtrayManagedImplementationInstructions : ashtrayImplementationInstructions,
    } };
    return { threadId, collaborationMode };
  }

  private publishFreshChat(threadId: string, { input, clientId, attempt, permissions }: Context) {
    const fresh = this.options.fresh.get(threadId);
    if (!fresh) return;
    const { text, effort } = input;
    fresh.chat = { ...fresh.chat, preview: text.trim().slice(0, 200),
      ...(effort ? { reasoningEffort: effort } : {}),
      ...(input.permissions || attempt ? { permissions } : {}),
    };
    this.options.patchGeneration(clientId, { threadId, chat: fresh.chat });
    this.options.historyChanged(threadId);
  }

  private async storeDraftAttempt(threadId: string, clientId: string, attempt: AshtrayChat): Promise<void> {
    const storage = this.options.settings.ashtray;
    if (!storage) throw new Error("Ashtray drafting is unavailable.");
    const stored = attempt.draft ? { ...attempt, approvedDraftName: attempt.draft.name } : attempt;
    await storage.write(threadId, stored);
    if (stored.draft) {
      this.options.ashtrayApprovals.forget(threadId);
      const fresh = this.options.fresh.get(threadId);
      if (fresh) fresh.chat = { ...fresh.chat, approved: true };
      this.options.patchGeneration(clientId, { ashtray: stored, ...(fresh ? { chat: fresh.chat } : {}) });
      this.options.historyChanged(threadId);
    }
  }

  private async beginManagedImplementation(threadId: string, clientId: string, folder: ProjectFolder | undefined, scope: ManagedCiScope) {
    const { managedCi } = this.options.settings;
    if (!managedCi || !folder) throw new Error("Managed CI needs a project folder.");
    const { worktree } = await managedCi.begin(threadId, clientId, folder.path, scope);
    return worktree;
  }

  private cancelBeforeDispatch(threadId: string, clientId: string, worktree: string | undefined) {
    if (worktree) this.options.settings.managedCi?.finish(threadId, clientId, false);
    this.options.patchGeneration(clientId, { phase: "interrupted" });
    this.options.submissions.delete(clientId);
  }

  private dispatch(threadId: string, { input, clientId, cwd, permissions }: Context,
    collaborationMode: CollaborationMode | undefined, worktree: string | undefined, outputSchema: OutputSchema,
  ) {
    const ask = permissions === "ask";
    return this.options.transport.request("turn/start", {
      threadId,
      model: collaborationMode || !input.threadId ? undefined : input.model,
      effort: collaborationMode ? undefined : input.effort,
      summary: "auto",
      collaborationMode,
      cwd: worktree,
      sandboxPolicy: sandboxPolicyFor(permissions, worktree ?? cwd),
      approvalPolicy: ask ? "on-request" : "never",
      approvalsReviewer: ask ? "user" : undefined,
      clientUserMessageId: clientId,
      input: [{ type: "text", text: input.text, text_elements: [] }],
      outputSchema,
    });
  }

  private failSubmission(submission: Submission, error: unknown, managed: boolean) {
    const { clientId } = submission;
    const current = this.options.getGeneration(clientId);
    if (!current || this.options.submissions.get(clientId) !== submission) return;
    const phase = error instanceof CodexConnectionError ? "unknown" : "failed";
    this.options.patchGeneration(clientId, {
      phase,
      approvals: undefined,
      messages: current.messages.map(message => settleActivity(message, "interrupted")),
      error: phase === "unknown"
        ? "Delivery is uncertain. Reconnect to check saved history."
        : errorMessage(error),
    });
    if (phase === "failed") {
      this.options.submissions.delete(clientId);
      if (current.threadId && managed) this.options.settings.managedCi?.finish(current.threadId, clientId, false);
    }
  }
}
