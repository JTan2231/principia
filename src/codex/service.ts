import { access, constants, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import type { ManagedCiScope } from "../shared/managed-ci";
import type {
  AppBridge,
  AppEventListener,
  AppRequests,
  AppState,
  ApprovalRequest,
  AshtrayChat,
  ChatSummary,
  Generation,
  ModelOption,
  PermissionMode,
  ProjectFolder,
} from "../shared/rpc";
import { displayActivity, settleActivity } from "./activity";
import { AshtrayApprovals } from "./ashtray-approvals";
import { AshtrayRevisions } from "./ashtray-revisions";
import {
  ashtrayApprovalPrompt,
  ashtrayDeveloperInstructions,
  ashtrayImplementationInstructions,
  ashtrayManagedImplementationInstructions,
  ashtrayOutputSchema,
  completeAshtrayDraft,
  finalDraftText,
} from "./ashtray";
import type { AshtrayStorage } from "./ashtray";
import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { CommandExecutionRequestApprovalResponse } from "./generated/v2/CommandExecutionRequestApprovalResponse";
import type { FileChangeRequestApprovalResponse } from "./generated/v2/FileChangeRequestApprovalResponse";
import type { ItemCompletedNotification } from "./generated/v2/ItemCompletedNotification";
import type { ItemStartedNotification } from "./generated/v2/ItemStartedNotification";
import type { McpServerElicitationRequestResponse } from "./generated/v2/McpServerElicitationRequestResponse";
import type { PermissionsRequestApprovalResponse } from "./generated/v2/PermissionsRequestApprovalResponse";
import type { Project } from "./generated/v2/Project";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import type { TurnStartedNotification } from "./generated/v2/TurnStartedNotification";
import type { SandboxPolicy } from "./generated/v2/SandboxPolicy";
import { ASHTRAY_APPROVAL_LABEL, displayMessage, displayTurn, LiveTranscript, matchesClient, summarize, upsert } from "./transcript";
import { CodexConnectionError, CodexTransport, isObject } from "./transport";
import type { IncomingMessage } from "./transport";

type Options = {
  binary: string;
  codexHome: string;
  cwd: string;
  openSignInUrl: (url: string) => void;
  chatPermissions?: {
    read(threadId: string): Promise<PermissionMode | undefined>;
    write(threadId: string, value: PermissionMode): Promise<void>;
    remove(threadId: string): Promise<void>;
  };
  ashtray?: AshtrayStorage;
  readAshtrayGuidelines?: () => Promise<string | null>;
  managedCi?: {
    begin(threadId: string, clientId: string, cwd: string, scope: ManagedCiScope): Promise<{ worktree: string }>;
    finish(threadId: string, clientId: string, completed: boolean): void;
    pendingImplementations(): Promise<{ threadId: string; clientId: string }[]>;
    remove(threadId: string): Promise<void>;
  };
};
type Params<Method extends keyof AppRequests> = AppRequests[Method]["params"];
type ServerRequest = Extract<IncomingMessage, { type: "request" }>;
type ApprovalItem = Extract<ThreadItem, { type: "commandExecution" | "fileChange" }>;
type FreshChat = { chat: ChatSummary; cwd: string };
type Submission = {
  clientId: string;
  turnRequested: boolean;
  previousTurnId?: string | null;
  interruptSent: boolean;
  transcript: LiveTranscript;
  delegatedTurns: Map<string, string>;
  approvalItems?: Map<string, ApprovalItem>;
  approvals?: Map<string, { request: ApprovalRequest; message: ServerRequest; threadId: string; turnId: string }>;
};
const PAGE_SIZE = 25;
const RETAINED_TURNS = 10;
const ACCOUNT_OPERATION = Symbol("account operation");
const PROJECT_OPERATION = Symbol("project operation");
const HISTORY_NOTIFICATIONS = new Set([
  "thread/name/updated",
  "thread/archived",
  "thread/unarchived",
  "thread/deleted",
  "thread/reverted",
]);

function projectFolder(project: Project): ProjectFolder | undefined {
  const root = project.roots.at(0);
  if (project.roots.length === 1 && root && isAbsolute(root.path)) {
    return { id: project.id, name: project.name, path: root.path };
  }
  return undefined;
}

async function resolveDirectory(path: string): Promise<string> {
  try {
    if (!isAbsolute(path)) throw new Error("Project folder path is relative.");
    const resolved = await realpath(path);
    if (!(await stat(resolved)).isDirectory()) throw new Error("Project folder path is not a directory.");
    // oxlint-disable-next-line eslint/no-bitwise -- Request read and search access in one filesystem check.
    await access(resolved, constants.R_OK | constants.X_OK);
    return resolved;
  } catch {
    throw unavailableFolder(path);
  }
}

function unavailableFolder(path: string): Error {
  return new Error(`Project folder unavailable: ${path}. Restore access to the folder and try again.`);
}

function verifyProjectCwd(actual: string, folder: ProjectFolder): void {
  if (actual !== folder.path) {
    throw new Error(`Codex could not use the chat’s project folder: ${folder.path}.`);
  }
}

function inProgress(generation: Generation | undefined): boolean {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

async function checkProjectPath(path: string): Promise<void> {
  if (await resolveDirectory(path) !== path) throw unavailableFolder(path);
}

function rejectServerRequest(message: ServerRequest) {
  switch (message.method) {
    case "item/commandExecution/requestApproval":
      message.respond({ result: { decision: "decline" } satisfies CommandExecutionRequestApprovalResponse });
      break;
    case "item/fileChange/requestApproval":
      message.respond({ result: { decision: "decline" } satisfies FileChangeRequestApprovalResponse });
      break;
    case "item/permissions/requestApproval":
      message.respond({ result: { permissions: {}, scope: "turn" } satisfies PermissionsRequestApprovalResponse });
      break;
    case "mcpServer/elicitation/request":
      message.respond({ result: { action: "cancel", content: null, _meta: null } satisfies McpServerElicitationRequestResponse });
      break;
    case "applyPatchApproval":
    case "execCommandApproval":
      message.respond({ result: { decision: "abort" } satisfies ApplyPatchApprovalResponse });
      break;
    default:
      message.respond({ error: { code: -32_601, message: "Method not found" } });
  }
}

function errorMessage(error: unknown) {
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

function omitGenerations(generations: AppState["generations"], clientIds: string[]): AppState["generations"] {
  const omitted = new Set(clientIds);
  return Object.fromEntries(Object.entries(generations).filter(([id]) => !omitted.has(id)));
}

export class CodexService implements Omit<AppBridge,
  "subscribe" | "addProjectFolder" | "openChatLink" | "getNewChatDefaults" | "setNewChatDefaults" | "getAshtrayGuidelines" | "setAshtrayGuidelines" |
  "getManagedCiOptions" | "listManagedCi" | "managedCiAction"> {
  private readonly transport: CodexTransport;
  private readonly fresh = new Map<string, FreshChat>();
  private readonly draftSaves = new Map<string, Promise<AshtrayChat>>();
  private readonly ashtrayApprovals = new AshtrayApprovals((threadId, matches) => this.findTurn(threadId, matches));
  private readonly revisions: AshtrayRevisions;
  private readonly submissions = new Map<string, Submission>();
  private readonly mutating = new Set<string | symbol>();
  private state: AppState = { connection: "offline", account: "unknown", generations: {}, error: null };
  private connectionAttempt: Promise<AppState> | null = null;
  private closeAttempt: Promise<void> | null = null;
  private managedRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
  private loginId: string | null = null;
  private attempted = false;

  constructor(private readonly options: Options, private readonly emit: AppEventListener) {
    this.transport = new CodexTransport(options, (message) => this.onMessage(message), (error) => {
      clearTimeout(this.managedRecoveryTimer);
      this.fresh.clear();
      this.ashtrayApprovals.clear();
      this.loginId = null;
      const generations = { ...this.state.generations };
      for (const [clientId, submission] of this.submissions) {
        submission.approvalItems?.clear();
        submission.approvals?.clear();
        submission.delegatedTurns.clear();
        const generation = this.getGeneration(clientId);
        if (generation && inProgress(generation) && generation.phase !== "saving") {
          generations[clientId] = { ...generation, phase: "unknown", approvals: undefined,
            messages: generation.messages.map(message => settleActivity(message, "interrupted")),
            error: "Delivery is uncertain. Reconnect to check saved history." };
        }
      }
      this.revisions.disconnect();
      this.update({
        connection: "offline",
        account: "unknown",
        generations,
        error: error.message,
      });
    });
    this.revisions = new AshtrayRevisions({
      transport: this.transport,
      ashtray: options.ashtray, readAshtrayGuidelines: options.readAshtrayGuidelines,
      findTurn: (threadId, clientId) => this.findClientTurn(threadId, clientId),
      checkCwd: source => this.checkRevisionCwd(source),
      publish: ashtrayRevisions => this.update({ ashtrayRevisions }),
      promote: (threadId, ashtray) => {
        const generation = this.findGeneration(threadId);
        if (generation) this.patchGeneration(generation[0], { ashtray });
        this.historyChanged(threadId);
      },
    });
  }

  async getState(): Promise<AppState> {
    return this.connectionAttempt ?? (this.attempted ? this.state : this.reconnect());
  }

  reconnect(): Promise<AppState> {
    if (this.connectionAttempt) return this.connectionAttempt;
    if (this.state.connection === "ready") return Promise.resolve(this.state);
    this.attempted = true;
    this.connectionAttempt = this.connect().finally(() => { this.connectionAttempt = null; });
    return this.connectionAttempt;
  }

  async login(): Promise<void> {
    await this.mutate(ACCOUNT_OPERATION, async () => {
      if (this.loginId || this.state.account === "signedIn") return;
      const result = await this.transport.request("account/login/start", { type: "chatgpt" });
      if (!isObject(result) || result.type !== "chatgpt" || typeof result.loginId !== "string" || !result.loginId) {
        throw new Error("Codex returned an invalid ChatGPT sign-in response.");
      }
      this.loginId = result.loginId;
      this.update({ account: "signingIn", error: null });
      try {
        if (typeof result.authUrl !== "string" || new URL(result.authUrl).protocol !== "https:") {
          throw new Error("Codex returned an invalid sign-in URL.");
        }
        this.options.openSignInUrl(result.authUrl);
      } catch {
        await this.cancelPendingLogin().catch(() => {
          // Preserve the browser launch error if cancellation also fails.
        });
        throw new Error("Could not open your browser for ChatGPT sign-in.");
      }
    });
  }

  async cancelLogin(): Promise<void> {
    await this.mutate(ACCOUNT_OPERATION, () => this.cancelPendingLogin());
  }

  async logout(): Promise<AppState> {
    return this.mutate(ACCOUNT_OPERATION, async () => {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- The typed positional RPC argument is required.
      await this.transport.request("account/logout", undefined);
      this.loginId = null;
      this.update({ account: await this.readAccount(), error: null });
      return this.state;
    });
  }

  async listModels(): Promise<ModelOption[]> {
    if (this.state.account !== "signedIn") throw new Error("Sign in to load models.");
    const models: ModelOption[] = [];
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.transport.request("model/list", {
        cursor, limit: PAGE_SIZE, includeHidden: false,
      });
      for (const { model, displayName, isDefault, defaultReasoningEffort, supportedReasoningEfforts } of data) {
        models.push({
          model, displayName, isDefault, defaultReasoningEffort,
          // oxlint-disable-next-line typescript/no-unnecessary-condition -- Accept catalog responses that omit the list.
          supportedReasoningEfforts: (supportedReasoningEfforts ?? []).map(option => option.reasoningEffort),
        });
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a model catalog cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return models;
  }

  async listProjects(): Promise<ProjectFolder[]> {
    const projects: ProjectFolder[] = [];
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.transport.request("project/list", { cursor, limit: PAGE_SIZE });
      for (const project of data) {
        const folder = projectFolder(project);
        if (folder) projects.push(folder);
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a project catalog cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return projects;
  }

  async addProjectFolder(path: string): Promise<ProjectFolder> {
    return this.mutate(PROJECT_OPERATION, async () => {
      const directory = await resolveDirectory(path);
      const existing = (await this.listProjects()).find(project => project.path === directory);
      if (existing) return existing;
      const { project } = await this.transport.request("project/create", {
        name: basename(directory) || directory,
        roots: [{ path: directory }],
        idempotencyKey: crypto.randomUUID(),
      });
      const folder = projectFolder(project);
      if (!folder || folder.path !== directory) throw new Error("Codex returned an invalid project folder.");
      return folder;
    });
  }

  async listChats({ cursor }: Params<"listChats">) {
    const { data, nextCursor } = await this.transport.request("thread/list", {
      archived: false,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sourceKinds: ["vscode", "appServer"],
      sortKey: "updated_at",
      sortDirection: "desc",
    });
    const listed = await Promise.all(data.filter(thread => !thread.ephemeral).map(async (thread) => {
      const fresh = this.fresh.get(thread.id)?.chat;
      const ashtray = await this.options.ashtray?.read(thread.id);
      const chat = summarize(thread, Boolean(ashtray) || fresh?.type === "ashtray");
      return this.withChatMetadata(fresh && !chat.preview ? { ...fresh, name: chat.name ?? fresh.name } : chat, ashtray);
    }));
    if (cursor) return { data: listed, nextCursor };
    const listedIds = new Set(listed.map(chat => chat.id));
    const pending = [...this.fresh.values()].toReversed().flatMap(({ chat }) =>
      chat.preview && !listedIds.has(chat.id) ? [chat] : []);
    return { data: [...pending, ...listed], nextCursor };
  }

  async readChat({ threadId, cursor }: Params<"readChat">) {
    const fresh = this.fresh.get(threadId);
    if (fresh) {
      const ashtray = await this.options.ashtray?.read(threadId) ?? this.findGeneration(threadId)?.[1].ashtray;
      return {
        chat: await this.withChatMetadata(fresh.chat, ashtray),
        data: [],
        nextCursor: null,
        ...(ashtray ? { ashtray } : {}),
      };
    }
    const [{ thread }, { data, nextCursor }, stored] = await Promise.all([
      this.transport.request("thread/read", { threadId }),
      this.listTurns(threadId, cursor),
      this.options.ashtray?.read(threadId),
    ]);
    let ashtray = stored;
    const pending = this.draftSaves.get(threadId);
    if (pending) {
      ashtray = await pending;
    } else if (!cursor && ashtray?.clientId && !ashtray.draft && !ashtray.error &&
               !inProgress(this.findGeneration(threadId)?.[1])) {
      const clientId = ashtray.clientId;
      const turn = data.find((item) => matchesClient(item, clientId));
      if (turn?.status === "completed") ashtray = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items));
    }
    return {
      chat: await this.withChatMetadata(summarize(thread, Boolean(ashtray)), ashtray),
      data: data.toReversed().map((turn) => displayTurn(turn, ashtray)),
      nextCursor,
      ...(ashtray ? { ashtray } : {}),
    };
  }

  private async withChatMetadata(chat: ChatSummary, ashtray: AshtrayChat | null | undefined): Promise<ChatSummary> {
    const permissions = ashtray ? ashtray.permissions : await this.options.chatPermissions?.read(chat.id);
    const summary = permissions ? { ...chat, permissions } : chat;
    return ashtray ? { ...summary, approved: await this.ashtrayApprovals.isApproved(chat.id, ashtray) } : summary;
  }

  async send(params: Params<"send">) {
    return this.mutate(params.threadId, () => this.sendMessage(params));
  }

  async managedCiProjectPath(projectId: string): Promise<string> {
    return (await this.requireProjectFolder(projectId)).path;
  }

  async approveAshtrayDraft({ threadId, draftName, permissions, comments, ciScope }: Params<"approveAshtrayDraft">) {
    return this.mutate(threadId, async () => {
      if (this.state.account !== "signedIn") throw new Error("Sign in before approving the draft.");
      const ashtray = await this.options.ashtray?.read(threadId);
      if (!ashtray?.draft || !ashtray.clientId) throw new Error("This chat has no saved Ashtray draft to approve.");
      if (ashtray.draft.name !== draftName) throw new Error("The draft changed. Review the current draft before approving.");
      const implementationPermissions = permissions ?? ashtray.permissions;
      if (implementationPermissions !== "ask" && implementationPermissions !== "full-access") {
        throw new Error("Choose Ask for Approval or Full Access to implement this draft.");
      }
      const latest = ashtray.implementationClientIds?.at(-1);
      if (latest) {
        const previous = await this.findClientTurn(threadId, latest);
        // Older versions could complete an implementation turn with Read-only access.
        if (previous?.status === "completed" && (ashtray.permissions === "ask" || ashtray.permissions === "full-access")) {
          throw new Error("This draft already has a completed implementation run.");
        }
        if (previous?.status === "inProgress") throw new Error("This Ashtray draft is already being implemented.");
      }
      const [{ thread }, turn] = await Promise.all([
        this.transport.request("thread/read", { threadId }),
        this.completedDraftTurn(threadId, ashtray.clientId),
      ]);
      const request = turn?.items.find(item => item.type === "userMessage" && item.clientId === ashtray.clientId);
      const original = request && displayMessage(request)?.text;
      if (!original?.trim()) throw new Error("Could not find the original Ashtray request.");

      if (ciScope && (!thread.projectId || !this.options.managedCi)) {
        throw new Error("Select a project folder with a Telete workflow.");
      }
      const result = await this.submitTurn({
        threadId, projectId: thread.projectId ?? undefined,
        text: ashtrayApprovalPrompt(original, ashtray.draft, comments, Boolean(ciScope)),
        model: thread.model ?? undefined, effort: thread.reasoningEffort ?? undefined,
        permissions: implementationPermissions,
      }, ashtray, ciScope);
      this.revisions.retainActivity(threadId);
      return result;
    });
  }

  async reviseAshtrayDraft(params: Params<"reviseAshtrayDraft">): Promise<void> {
    await this.mutate(params.threadId, async () => {
      if (this.state.account !== "signedIn") throw new Error("Sign in before revising the draft.");
      await this.revisions.start(params);
    });
  }

  stopAshtrayRevision({ threadId }: Params<"stopAshtrayRevision">): Promise<void> {
    return this.revisions.stop(threadId);
  }

  retryAshtrayRevisionSave({ threadId }: Params<"retryAshtrayRevisionSave">): Promise<void> {
    return this.mutate(threadId, () => this.revisions.retrySave(threadId));
  }

  private async checkRevisionCwd(source: Thread): Promise<string> {
    const folder = source.projectId ? await this.requireProjectFolder(source.projectId) : undefined;
    const cwd = await resolveDirectory(source.cwd);
    if (folder) verifyProjectCwd(cwd, folder);
    return cwd;
  }

  private async sendMessage({ threadId, projectId, clientId, text, model, effort, permissions, type }: Params<"send">) {
    if (this.state.account !== "signedIn") throw new Error("Sign in before sending a message.");
    if (!text.trim()) throw new Error("Enter a message.");
    let previous = threadId ? await this.options.ashtray?.read(threadId) : null;
    const drafting = threadId ? Boolean(previous) : type === "ashtray";
    if (threadId && type && drafting !== (type === "ashtray")) throw new Error("A saved chat keeps its chat type.");
    if (drafting && !this.options.ashtray) throw new Error("Ashtray drafting is unavailable.");
    if (projectId !== undefined && threadId) {
      throw new Error("Choose a project folder when starting a new chat.");
    }
    if (threadId && previous?.clientId && !previous.draft && !previous.error && !this.fresh.has(threadId)) {
      const turn = await this.completedDraftTurn(threadId, previous.clientId);
      if (turn) {
        previous = await this.completeDraft(threadId, previous, finalDraftText(turn.items));
        this.historyChanged(threadId);
      }
    }
    if (previous?.draft) throw new Error("This chat already has a saved Ashtray draft.");
    if (previous?.canRetrySave === true) throw new Error("Retry saving this chat’s Ashtray draft.");
    if (threadId && this.draftSaves.has(threadId)) throw new Error("Wait for the Ashtray draft to save.");
    const fresh = threadId ? this.fresh.get(threadId) : undefined;
    let assignment: string | null | undefined = projectId;
    if (fresh) assignment = fresh.chat.projectId;
    else if (threadId) assignment = (await this.transport.request("thread/read", { threadId })).thread.projectId;
    return this.submitTurn({
      threadId, projectId: assignment ?? undefined, clientId, text, model, effort, permissions,
    }, drafting ? { draft: null } : undefined);
  }

  private async submitTurn(
    { threadId: requestedThreadId, projectId, clientId = crypto.randomUUID(), text, model, effort, permissions: selectedPermissions }: Params<"send">,
    ashtray?: AshtrayChat,
    ciScope?: ManagedCiScope,
  ) {
    let threadId = requestedThreadId;
    const folder = projectId ? await this.requireProjectFolder(projectId) : undefined;
    const cwd = folder?.path ?? this.options.cwd;
    if (Object.hasOwn(this.state.generations, clientId)) throw new Error("This message was already submitted.");
    const implementing = Boolean(ashtray?.draft);
    const drafting = Boolean(ashtray && !implementing);
    const permissions = selectedPermissions ?? "read-only";
    const attempt: AshtrayChat | undefined = ashtray?.draft
      ? { ...ashtray, permissions, implementationClientIds: [...(ashtray.implementationClientIds ?? []), clientId] }
      : drafting ? { draft: null, clientId, permissions } : undefined;
    const ask = permissions === "ask";
    let worktree: string | undefined;
    const previous = threadId ? this.findGeneration(threadId) : undefined;
    const submission: Submission = {
      clientId, turnRequested: false, interruptSent: false, delegatedTurns: new Map(),
      transcript: new LiveTranscript(implementing ? "implementing" : drafting ? "drafting" : "chat"),
      previousTurnId: previous?.[1].turnId,
      ...(ask ? { approvalItems: new Map(), approvals: new Map() } : {}),
    };
    this.submissions.set(clientId, submission);
    const generations = previous ? omitGenerations(this.state.generations, [previous[0]]) : this.state.generations;
    if (previous) this.submissions.delete(previous[0]);
    const generation: Generation = {
      threadId: threadId ?? null,
      turnId: null,
      phase: "sending",
      messages: [{ id: clientId, clientId, kind: "user", text: implementing ? ASHTRAY_APPROVAL_LABEL : text }],
      error: null,
      ...(attempt ? { ashtray: attempt } : {}),
    };
    this.update({ generations: { ...generations, [clientId]: generation } });

    try {
      const turnModel = threadId ? model : undefined;
      let collaborationMode: CollaborationMode | undefined;
      if (threadId) {
        const fresh = this.fresh.get(threadId);
        const current = fresh ?? await this.resumeIdle(threadId, cwd, drafting);
        if ((current.chat.projectId ?? null) !== (folder?.id ?? null)) {
          throw new Error("This chat’s project changed. Reopen the chat and try again.");
        }
        if (folder) {
          verifyProjectCwd(current.cwd, folder);
        } else if (fresh && current.cwd !== cwd && current.cwd !== await realpath(cwd)) {
          throw new Error("Codex could not use the default working directory. Start a new chat to try again.");
        }
        if (implementing) {
          const effectiveModel = model ?? current.chat.model;
          if (!effectiveModel) throw new Error("Codex could not determine the draft's model.");
          // Resume leaves historical developer instructions in the conversation.
          collaborationMode = { mode: "default", settings: {
            model: effectiveModel,
            reasoning_effort: effort ?? current.chat.reasoningEffort,
            developer_instructions: ciScope ? ashtrayManagedImplementationInstructions : ashtrayImplementationInstructions,
          } };
        }
      } else {
        threadId = await this.startEmpty(model, drafting, folder);
      }
      const fresh = this.fresh.get(threadId);
      if (fresh) {
        fresh.chat = { ...fresh.chat, preview: text.trim().slice(0, 200),
          ...(effort ? { reasoningEffort: effort } : {}),
          ...(selectedPermissions || attempt ? { permissions } : {}),
        };
        this.patchGeneration(clientId, { threadId, chat: fresh.chat });
        this.historyChanged(threadId);
      }
      if (folder) await checkProjectPath(folder.path);
      const outputSchema = drafting ? ashtrayOutputSchema(await this.options.readAshtrayGuidelines?.()) : undefined;
      if (attempt) {
        const storage = this.options.ashtray;
        if (!storage) throw new Error("Ashtray drafting is unavailable.");
        const stored = attempt.draft ? { ...attempt, approvedDraftName: attempt.draft.name } : attempt;
        await storage.write(threadId, stored);
        if (stored.draft) {
          this.ashtrayApprovals.forget(threadId);
          if (fresh) fresh.chat = { ...fresh.chat, approved: true };
          this.patchGeneration(clientId, { ashtray: stored, ...(fresh ? { chat: fresh.chat } : {}) });
          this.historyChanged(threadId);
        }
      } else if (selectedPermissions) {
        await this.options.chatPermissions?.write(threadId, selectedPermissions);
      }
      if (ciScope) {
        if (!this.options.managedCi || !folder) throw new Error("Managed CI needs a project folder.");
        ({ worktree } = await this.options.managedCi.begin(threadId, clientId, folder.path, ciScope));
      }
      if (this.getGeneration(clientId)?.phase === "stopping") {
        if (worktree) this.options.managedCi?.finish(threadId, clientId, false);
        this.patchGeneration(clientId, { phase: "interrupted" });
        this.submissions.delete(clientId);
        return { threadId };
      }
      submission.turnRequested = true;
      const { turn } = await this.transport.request("turn/start", {
        threadId,
        model: collaborationMode ? undefined : turnModel,
        effort: collaborationMode ? undefined : effort,
        summary: "auto",
        collaborationMode,
        cwd: worktree,
        sandboxPolicy: sandboxPolicyFor(permissions, worktree ?? cwd),
        approvalPolicy: ask ? "on-request" : "never",
        approvalsReviewer: ask ? "user" : undefined,
        clientUserMessageId: clientId,
        input: [{ type: "text", text, text_elements: [] }],
        outputSchema,
      });
      if (this.submissions.get(clientId) === submission) await this.handleTurn(threadId, turn);
      return { threadId };
    } catch (error) {
      this.failSubmission(submission, error, Boolean(worktree));
      throw error;
    }
  }

  private failSubmission(submission: Submission, error: unknown, managed: boolean) {
    const { clientId } = submission;
    const current = this.getGeneration(clientId);
    if (!current || this.submissions.get(clientId) !== submission) return;
    const phase = error instanceof CodexConnectionError ? "unknown" : "failed";
    this.patchGeneration(clientId, {
      phase,
      approvals: undefined,
      messages: current.messages.map(message => settleActivity(message, "interrupted")),
      error: phase === "unknown"
        ? "Delivery is uncertain. Reconnect to check saved history."
        : errorMessage(error),
    });
    if (phase === "failed") {
      this.submissions.delete(clientId);
      if (current.threadId && managed) this.options.managedCi?.finish(current.threadId, clientId, false);
    }
  }

  // oxlint-disable-next-line typescript/require-await -- This RPC handler must reject asynchronously when an approval is stale.
  async respondToApproval({ id, decision }: Params<"respondToApproval">): Promise<void> {
    const submission = [...this.submissions.values()].find(current => current.approvals?.has(id) === true);
    const approvals = submission?.approvals;
    const phase = submission && this.getGeneration(submission.clientId)?.phase;
    const pending = approvals?.get(id);
    if (!submission || !approvals || !pending || (phase !== "sending" && phase !== "running")) {
      throw new Error("This approval request is no longer pending.");
    }
    pending.message.respond({ result: { decision } });
    approvals.delete(id);
    this.updateApprovals(submission);
  }

  async stop({ threadId }: Params<"stop">): Promise<void> {
    const current = this.findGeneration(threadId);
    if (current) await this.stopGeneration(current[0]);
  }

  private async stopGeneration(clientId: string): Promise<void> {
    const generation = this.getGeneration(clientId);
    if (!generation || !inProgress(generation) || generation.phase === "saving") return;
    this.patchGeneration(clientId, { phase: "stopping", error: null });
    await this.interrupt(clientId);
  }

  async retryAshtraySave({ threadId }: Params<"retryAshtraySave">): Promise<void> {
    await this.mutate(threadId, async () => {
      const ashtray = await this.options.ashtray?.read(threadId);
      if (!ashtray?.clientId || ashtray.canRetrySave !== true) throw new Error("This chat has no Ashtray save to retry.");
      const turn = await this.completedDraftTurn(threadId, ashtray.clientId);
      if (!turn) throw new Error("Could not find the completed Ashtray response.");
      const result = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items), true);
      const current = this.findGeneration(threadId);
      if (current) this.patchGeneration(current[0], { ashtray: result });
      this.historyChanged(threadId);
    });
  }

  async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    await this.mutate(threadId, async () => {
      const title = name.trim();
      if (!title) throw new Error("Enter a chat name.");
      await this.transport.request("thread/name/set", { threadId, name: title });
      const fresh = this.fresh.get(threadId);
      if (fresh) fresh.chat = { ...fresh.chat, name: title };
      const current = this.findGeneration(threadId);
      if (current?.[1].chat) this.patchGeneration(current[0], { chat: { ...current[1].chat, name: title } });
      this.historyChanged(threadId);
    });
  }

  async deleteChat({ threadId }: Params<"deleteChat">): Promise<void> {
    await this.mutate(threadId, async () => {
      await this.transport.request("thread/delete", { threadId });
      this.revisions.clear(threadId);
      await Promise.allSettled([
        this.options.ashtray?.remove?.(threadId),
        this.options.chatPermissions?.remove(threadId),
        this.options.managedCi?.remove(threadId),
      ]);
      this.fresh.delete(threadId);
      this.ashtrayApprovals.forget(threadId);
      this.removeGeneration(threadId);
      this.historyChanged(threadId);
    });
  }

  async branchChat({ threadId, beforeTurnId }: Params<"branchChat">) {
    return this.mutate(threadId, async () => {
      if (await this.options.ashtray?.read(threadId)) throw new Error("Start a new chat to make another Ashtray draft.");
      const { thread: parent } = await this.transport.request("thread/read", { threadId });
      const folder = parent.projectId ? await this.requireProjectFolder(parent.projectId) : undefined;
      const previous = await this.previousTurn(threadId, beforeTurnId);
      if (!previous) return { threadId: await this.startEmpty(undefined, false, folder) };
      const { thread, cwd } = await this.transport.request("thread/fork", {
        threadId,
        lastTurnId: previous.id,
        cwd: folder?.path ?? this.options.cwd,
        sandbox: "read-only",
        approvalPolicy: "never",
        excludeTurns: true,
        ephemeral: false,
      });
      if (folder) {
        verifyProjectCwd(cwd, folder);
        if (thread.projectId !== folder.id) throw new Error("Codex did not copy the project to the new chat.");
      }
      this.historyChanged(thread.id);
      return { threadId: thread.id };
    });
  }

  async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    await this.mutate(threadId, async () => {
      if (await this.options.ashtray?.read(threadId)) throw new Error("Ashtray drafting chats do not support removing turns.");
      const { thread } = await this.transport.request("thread/read", { threadId });
      if (thread.historyMode !== "paginated") {
        throw new Error("This saved chat does not support removing later turns.");
      }
      await this.resumeIdle(threadId, thread.projectId ? undefined : this.options.cwd);
      await this.transport.request("thread/revert", { threadId, beforeTurnId });
      this.removeGeneration(threadId);
      this.historyChanged(threadId);
    });
  }

  close(): Promise<void> {
    this.closeAttempt ??= this.shutdown();
    return this.closeAttempt;
  }

  private async shutdown(): Promise<void> {
    clearTimeout(this.managedRecoveryTimer);
    const stops = [
      ...[...this.submissions.keys()].map(clientId => this.stopGeneration(clientId)),
      ...this.revisions.stopPending(),
    ];
    if (stops.length > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.allSettled(stops),
          new Promise<void>((resolve) => { timer = setTimeout(resolve, 500); }),
        ]);
      } catch {
        // Closing the transport still ends the local session.
      } finally {
        clearTimeout(timer);
      }
    }
    await Promise.all([
      ...this.draftSaves.values(),
      ...this.revisions.pendingSaves(),
    ]);
    await this.transport.close();
  }

  private async connect(): Promise<AppState> {
    this.update({ connection: "connecting", error: null });
    try {
      await this.transport.connect();
    } catch (error) {
      this.update({ connection: "offline", account: "unknown", error: errorMessage(error) });
      return this.state;
    }
    try {
      await this.refreshAccount();
    } catch (error) {
      this.update({ account: "unknown", error: errorMessage(error) });
    }
    const unknown = Object.entries(this.state.generations).filter(([, generation]) => generation.phase === "unknown");
    await Promise.all(unknown.map(([clientId, generation]) => this.recoverUnknownTurn(clientId, generation)));
    if (this.state.connection === "connecting") {
      this.update({ connection: "ready" });
      this.historyChanged();
      void this.recoverManagedImplementations();
    }
    return this.state;
  }

  private async recoverManagedImplementations(): Promise<void> {
    const ci = this.options.managedCi;
    if (!ci || this.closeAttempt || this.state.connection !== "ready") return;
    let retry = false;
    try {
      const pending = await ci.pendingImplementations();
      for (const { threadId, clientId } of pending) {
        const generation = this.getGeneration(clientId);
        if (this.submissions.has(clientId) && generation?.phase !== "unknown") continue;
        // oxlint-disable-next-line eslint/no-await-in-loop -- Bound requests to the Codex App Server.
        const turn = await this.findClientTurn(threadId, clientId).catch(() => null);
        if (turn === null || turn?.status === "inProgress") {
          retry = true;
        } else if (turn && generation?.phase === "unknown") {
          // oxlint-disable-next-line eslint/no-await-in-loop -- Reconcile the same saved turn with the live generation.
          await this.handleTurn(threadId, turn);
        } else {
          ci.finish(threadId, clientId, turn?.status === "completed");
        }
      }
    } catch {
      retry = true;
    }
    if (retry) {
      clearTimeout(this.managedRecoveryTimer);
      this.managedRecoveryTimer = setTimeout(() => { void this.recoverManagedImplementations(); }, 15_000);
    }
  }

  private async recoverUnknownTurn(clientId: string, generation: Generation): Promise<void> {
    if (!generation.threadId) return;
    const { threadId, turnId } = generation;
    try {
      const { data } = await this.listTurns(threadId);
      const turn = data.find((current) => current.id === turnId || matchesClient(current, clientId));
      if (this.getGeneration(clientId) !== generation) return;
      if (turn && turn.status !== "inProgress") {
        await this.handleTurn(threadId, turn);
      } else if (!turn && generation.ashtray?.draft) {
        this.submissions.delete(clientId);
        this.options.managedCi?.finish(threadId, clientId, false);
        this.patchGeneration(clientId, {
          phase: "failed",
          error: "No implementation turn was found in this chat. Check the log before approving again.",
        });
      }
    } catch {
      // An unmaterialized thread can disappear after a process exits.
      // Keep the uncertain result visible until the user chooses what to send next.
    }
  }

  private async mutate<Result>(key: string | symbol | undefined, action: () => Promise<Result>): Promise<Result> {
    if (this.closeAttempt) throw new CodexConnectionError("Codex is closing.");
    if (this.state.connection !== "ready") throw new CodexConnectionError("Reconnect to Codex first.");
    if (key !== undefined && (this.mutating.has(key) || (typeof key === "string" &&
        (inProgress(this.findGeneration(key)?.[1]) || this.draftSaves.has(key) ||
         this.revisions.inProgress(key))))) {
      throw new Error("Wait for the current operation to finish.");
    }
    if (key !== undefined) this.mutating.add(key);
    try {
      return await action();
    } finally {
      if (key !== undefined) this.mutating.delete(key);
    }
  }

  private async requireProjectFolder(projectId: string): Promise<ProjectFolder> {
    const { project } = await this.transport.request("project/read", { projectId });
    const folder = projectFolder(project);
    if (!folder) throw new Error("This project needs one local folder before you can use it in a chat.");
    await checkProjectPath(folder.path);
    return folder;
  }

  private async startEmpty(model?: string, ashtray = false, folder?: ProjectFolder): Promise<string> {
    const { thread, cwd } = await this.transport.request("thread/start", {
      model,
      projectId: folder?.id,
      cwd: folder?.path ?? this.options.cwd,
      ephemeral: false,
      sandbox: "read-only",
      approvalPolicy: "never",
      developerInstructions: ashtray ? ashtrayDeveloperInstructions : undefined,
    });
    if (folder) {
      verifyProjectCwd(cwd, folder);
      if (thread.projectId !== folder.id) throw new Error("Codex could not assign the new chat to the project.");
    }
    this.fresh.set(thread.id, { chat: summarize(thread, ashtray), cwd });
    return thread.id;
  }

  private async resumeIdle(threadId: string, cwd: string | undefined, drafting = false): Promise<FreshChat> {
    const { thread, cwd: effectiveCwd, model, reasoningEffort } = await this.transport.request("thread/resume", {
      threadId,
      cwd,
      excludeTurns: true,
      sandbox: "read-only",
      approvalPolicy: "never",
      developerInstructions: drafting ? ashtrayDeveloperInstructions : undefined,
    });
    if (thread.status.type === "active") throw new Error("This chat already has an active turn.");
    return { chat: { ...summarize(thread), model, reasoningEffort }, cwd: effectiveCwd };
  }

  private async listTurns(threadId: string, cursor?: string) {
    return this.transport.request("thread/turns/list", {
      threadId, cursor, limit: PAGE_SIZE, sortDirection: "desc", itemsView: "full",
    });
  }

  private async completedDraftTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    const turn = await this.findClientTurn(threadId, clientId);
    return turn?.status === "completed" ? turn : undefined;
  }

  private findClientTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    return this.findTurn(threadId, turn => matchesClient(turn, clientId));
  }

  private async findTurn(threadId: string, matches: (turn: Turn) => boolean): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.listTurns(threadId, cursor);
      const turn = data.find(candidate => matches(candidate));
      if (turn) return turn;
      if (!nextCursor) return undefined;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a history cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return undefined;
  }

  private async previousTurn(threadId: string, beforeTurnId: string): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    let found = false;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.listTurns(threadId, cursor);
      for (const turn of data) {
        if (found) return turn;
        if (turn.id === beforeTurnId) {
          if (turn.status === "inProgress") throw new Error("Wait for the selected turn to finish.");
          found = true;
        }
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a history cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    if (!found) throw new Error("The selected turn is no longer in this chat.");
    return undefined;
  }

  private async readAccount(): Promise<"signedIn" | "signedOut"> {
    const { account } = await this.transport.request("account/read", {});
    return account?.type === "chatgpt" ? "signedIn" : "signedOut";
  }

  private async refreshAccount(): Promise<void> {
    const account = await this.readAccount();
    if (!this.loginId) this.update({ account });
  }

  private async cancelPendingLogin(): Promise<void> {
    const loginId = this.loginId;
    if (!loginId) return;
    // Codex can report the canceled attempt as a failed login before replying.
    this.loginId = null;
    try {
      await this.transport.request("account/login/cancel", { loginId });
    } finally {
      const account = await this.readAccount().catch(() => "unknown" as const);
      if (this.state.connection === "ready") this.update({ account, error: null });
    }
  }

  private async finishLogin(loginId: string, success: boolean): Promise<void> {
    const account = success ? await this.readAccount().catch(() => "unknown" as const) : "signedOut";
    if (this.loginId !== loginId) return;
    this.loginId = null;
    this.update({
      account,
      error: account === "signedIn" ? null : "ChatGPT sign-in did not complete. Try again.",
    });
  }

  private async interrupt(clientId: string): Promise<void> {
    const generation = this.getGeneration(clientId);
    const submission = this.submissions.get(clientId);
    if (!generation?.threadId || !generation.turnId || !submission || submission.interruptSent) return;
    submission.interruptSent = true;
    try {
      await Promise.all([
        this.transport.request("turn/interrupt", { threadId: generation.threadId, turnId: generation.turnId }),
        ...[...submission.delegatedTurns].map(([threadId, turnId]) => this.interruptDelegate(threadId, turnId)),
      ]);
    } catch (error) {
      if (this.submissions.get(clientId) === submission && this.getGeneration(clientId)?.phase === "stopping") {
        submission.interruptSent = false;
        this.patchGeneration(clientId, { phase: "running", error: errorMessage(error) });
      }
      throw error;
    }
  }

  private async interruptDelegate(threadId: string, turnId: string) {
    await this.transport.request("turn/interrupt", { threadId, turnId }).catch(() => {
      // Delegated turns can finish while the interrupt is in flight.
    });
  }

  private onMessage(message: IncomingMessage) {
    if (message.type === "request") {
      if (!this.requestApproval(message)) rejectServerRequest(message);
      return;
    }
    const { method, params } = message;
    if (!isObject(params) || this.revisions.notify(method, params)) return;

    if (method === "account/login/completed") {
      if (typeof params.loginId === "string" && params.loginId === this.loginId && typeof params.success === "boolean") {
        void this.finishLogin(params.loginId, params.success);
      }
    } else if (method === "account/updated" && this.state.connection === "ready" && !this.loginId) {
      void this.refreshAccount().catch(() => {
        // Keep the current account state if the background refresh fails.
      });
    } else if (method === "thread/closed" && typeof params.threadId === "string") {
      this.fresh.delete(params.threadId);
    } else if (method === "project/changed") {
      this.emit({ type: "projectsChanged" });
    } else if (method === "thread/project/updated" && typeof params.threadId === "string" &&
               (typeof params.projectId === "string" || params.projectId === null)) {
      const fresh = this.fresh.get(params.threadId);
      if (fresh) fresh.chat = { ...fresh.chat, projectId: params.projectId };
      const current = this.findGeneration(params.threadId);
      if (current?.[1].chat) {
        this.patchGeneration(current[0], { chat: { ...current[1].chat, projectId: params.projectId } });
      }
      this.historyChanged(params.threadId);
    } else if (method === "serverRequest/resolved") {
      for (const submission of this.submissions.values()) {
        for (const [id, pending] of submission.approvals ?? []) {
          if (pending.message.id !== params.requestId || (Boolean(params.threadId) && pending.threadId !== params.threadId)) continue;
          submission.approvals?.delete(id);
          this.updateApprovals(submission);
          return;
        }
      }
    } else if (method === "turn/started" || method === "turn/completed") {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The method selects the pinned server's generated notification contract.
      const { threadId, turn } = params as TurnStartedNotification;
      void this.handleTurn(threadId, turn);
    } else if (method === "item/started" || method === "item/completed") {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Both methods carry the same generated item shape.
      const { threadId, turnId, item } = params as ItemStartedNotification | ItemCompletedNotification;
      const completed = method === "item/completed";
      const submission = this.rootSubmission(threadId, turnId);
      const generation = submission && this.getGeneration(submission.clientId);
      const approvalItems = (submission ?? this.delegatedSubmission(threadId, turnId))?.approvalItems;
      if (approvalItems && (item.type === "commandExecution" || item.type === "fileChange")) {
        const key = `${threadId}/${turnId}/${item.id}`;
        if (completed) approvalItems.delete(key);
        else approvalItems.set(key, item);
      }
      // A subagent can finish after the parent turn completes, even during the next submission.
      if (completed && item.type === "subAgentActivity" && generation?.turnId !== turnId) {
        const activity = displayActivity(item, true);
        if (activity) this.emit({ type: "chatActivity", threadId, turnId, message: activity });
        return;
      }
      if (!submission || !generation) return;
      const entry = submission.transcript.item(generation.messages, item, completed);
      if (entry) {
        this.patchGeneration(submission.clientId, { turnId, messages: upsert(generation.messages, entry) });
      }
    } else if (HISTORY_NOTIFICATIONS.has(method)) {
      const threadId = typeof params.threadId === "string" ? params.threadId
        : isObject(params.thread) && typeof params.thread.id === "string" ? params.thread.id : undefined;
      if (threadId && (method === "thread/deleted" || method === "thread/archived")) {
        this.fresh.delete(threadId);
        const current = this.findGeneration(threadId);
        if (current?.[1].chat) this.patchGeneration(current[0], { chat: undefined });
      }
      if (threadId && (method === "thread/deleted" || method === "thread/reverted")) this.ashtrayApprovals.forget(threadId);
      this.historyChanged(threadId);
    } else {
      this.handleActivityNotification(method, params);
    }
  }

  private handleActivityNotification(method: string, params: Record<string, unknown>) {
    const { threadId, turnId } = params;
    if (typeof threadId !== "string" || typeof turnId !== "string") return;
    const submission = this.rootSubmission(threadId, turnId);
    const generation = submission && this.getGeneration(submission.clientId);
    if (!submission || !generation) return;
    const message = submission.transcript.notify(generation.messages, method, params);
    if (message) this.patchGeneration(submission.clientId, { turnId, messages: upsert(generation.messages, message) });
  }

  private async handleTurn(threadId: string, turn: Turn) {
    const submission = this.rootSubmission(threadId, turn.id);
    const generation = submission && this.getGeneration(submission.clientId);
    const terminal = turn.status !== "inProgress";
    if (!submission || !generation) {
      const root = turn.rootTurnId ? [...this.submissions.values()].find(({ clientId }) => {
        const current = this.getGeneration(clientId);
        return current !== undefined && current.turnId === turn.rootTurnId && current.threadId !== threadId;
      }) : undefined;
      if (!root) {
        if (terminal) this.historyChanged(threadId);
        return;
      }
      if (terminal) {
        if (root.delegatedTurns.get(threadId) === turn.id) root.delegatedTurns.delete(threadId);
        let cleared = false;
        for (const [id, approval] of root.approvals ?? []) {
          if (approval.threadId !== threadId || approval.turnId !== turn.id) continue;
          root.approvals?.delete(id);
          cleared = true;
        }
        if (cleared) this.updateApprovals(root);
      } else {
        root.delegatedTurns.set(threadId, turn.id);
        if (this.getGeneration(root.clientId)?.phase === "stopping") void this.interruptDelegate(threadId, turn.id);
      }
      return;
    }
    const { clientId } = submission;
    let messages = generation.messages;
    for (const item of turn.items) {
      const message = submission.transcript.item(messages, item, terminal, terminal && turn.itemsView === "full");
      if (message) messages = upsert(messages, message);
    }
    if (terminal) {
      messages = messages.map(message => settleActivity(message, turn.status));
      this.fresh.delete(threadId);
      this.submissions.delete(clientId);
      for (const { request, message } of submission.approvals?.values() ?? []) {
        if (request.delegated === true) rejectServerRequest(message);
      }
    }
    if (turn.status === "completed" && generation.ashtray && submission.transcript.draftItems) {
      this.patchGeneration(clientId, { turnId: turn.id, phase: "saving", messages, error: null, approvals: undefined });
      // Notifications can omit turn items. Completed item events and saved history can supply the full text.
      const output = finalDraftText(submission.transcript.draftItems.values());
      const ashtray = await this.completeDraft(threadId, generation.ashtray, output);
      this.patchGeneration(clientId, { phase: "completed", ashtray });
      this.historyChanged(threadId);
      return;
    }
    const phase = turn.status === "inProgress"
      ? generation.phase === "stopping" ? "stopping" : "running"
      : turn.status;
    this.patchGeneration(clientId, {
      turnId: turn.id, phase, messages, error: turn.error?.message ?? null,
      ...(terminal ? { approvals: undefined } : {}),
    });
    if (terminal) {
      if (generation.ashtray?.draft) this.options.managedCi?.finish(threadId, clientId, turn.status === "completed");
      this.historyChanged(threadId);
    }
    if (phase === "stopping") {
      void this.interrupt(clientId).catch(() => {
        // The failed interrupt already updates the generation state.
      });
    }
  }

  private completeDraft(threadId: string, attempt: AshtrayChat, output: string | undefined, retry = false): Promise<AshtrayChat> {
    const pending = this.draftSaves.get(threadId);
    if (pending) return pending;
    const storage = this.options.ashtray;
    if (!storage) return Promise.reject(new Error("Ashtray drafting is unavailable."));
    const save = completeAshtrayDraft(storage, threadId, attempt, output, retry).finally(() => {
      this.draftSaves.delete(threadId);
    });
    this.draftSaves.set(threadId, save);
    return save;
  }

  private getGeneration(clientId: string): Generation | undefined {
    return Object.hasOwn(this.state.generations, clientId) ? this.state.generations[clientId] : undefined;
  }

  private findGeneration(threadId: string): [string, Generation] | undefined {
    return Object.entries(this.state.generations).find(([, generation]) => generation.threadId === threadId);
  }

  private rootSubmission(threadId: string, turnId: string): Submission | undefined {
    const current = this.findGeneration(threadId);
    if (!current) return undefined;
    const [clientId, generation] = current;
    const submission = this.submissions.get(clientId);
    if (submission?.turnRequested === true && submission.previousTurnId !== turnId &&
        (!generation.turnId || generation.turnId === turnId)) return submission;
    return undefined;
  }

  private delegatedSubmission(threadId: string, turnId: string): Submission | undefined {
    return [...this.submissions.values()].find(submission => submission.delegatedTurns.get(threadId) === turnId);
  }

  private requestApproval(message: ServerRequest): boolean {
    const { method, params } = message;
    if (!isObject(params) || typeof params.threadId !== "string" || typeof params.turnId !== "string") return false;
    const root = this.rootSubmission(params.threadId, params.turnId);
    const submission = root ?? this.delegatedSubmission(params.threadId, params.turnId);
    const generation = submission && this.getGeneration(submission.clientId);
    if (!submission?.approvals || !generation || (generation.phase !== "sending" && generation.phase !== "running")) return false;

    const item = typeof params.itemId === "string"
      ? submission.approvalItems?.get(`${params.threadId}/${params.turnId}/${params.itemId}`) : undefined;
    const id = crypto.randomUUID();
    const reason = typeof params.reason === "string" ? params.reason : undefined;
    let request: ApprovalRequest;
    if (method === "item/commandExecution/requestApproval") {
      if (Array.isArray(params.availableDecisions) && !params.availableDecisions.includes("accept")) return false;
      const network = params.networkApprovalContext;
      if (isObject(network) && typeof network.host === "string") {
        const detail = typeof network.protocol === "string" ? `${network.host} (${network.protocol})` : network.host;
        request = { id, kind: "network", detail, reason };
      } else {
        const terminal = params.kind === "writeStdin";
        const detail = typeof params.command === "string" ? params.command
          : !terminal && item?.type === "commandExecution" ? item.command : undefined;
        if (!detail?.trim()) return false;
        const cwd = typeof params.cwd === "string" ? params.cwd : item?.type === "commandExecution" ? item.cwd : undefined;
        request = { id, kind: terminal ? "terminal" : "command", detail, cwd, reason };
      }
    } else if (method === "item/fileChange/requestApproval" && item?.type === "fileChange" && item.changes.length > 0) {
      const detail = item.changes.map(({ path, kind, diff }) => {
        const target = kind.type === "update" && kind.move_path ? `${path} → ${kind.move_path}` : path;
        return `${target}\n${diff}`;
      }).join("\n\n");
      request = { id, kind: "file", detail, reason };
    } else {
      return false;
    }
    if (!root) request.delegated = true;
    submission.approvals.set(id, { request, message, threadId: params.threadId, turnId: params.turnId });
    this.updateApprovals(submission);
    return true;
  }

  private updateApprovals(submission: Submission) {
    const { approvals } = submission;
    this.patchGeneration(submission.clientId, {
      approvals: approvals && approvals.size > 0 ? [...approvals.values()].map(value => value.request) : undefined,
    });
  }

  private update(change: Partial<AppState>) {
    this.state = { ...this.state, ...change };
    this.emit({ type: "state", state: this.state });
  }

  private patchGeneration(clientId: string, change: Partial<Generation>) {
    const generation = this.getGeneration(clientId);
    if (!generation) return;
    let generations = { ...this.state.generations, [clientId]: { ...generation, ...change } };
    if (change.phase === "completed" || change.phase === "interrupted") {
      const settled = Object.entries(generations).filter(([id, current]) =>
        id !== clientId && Boolean(current.turnId) && (current.phase === "completed" || current.phase === "interrupted"));
      const discarded = settled.slice(0, Math.max(0, settled.length - RETAINED_TURNS + 1)).map(([id]) => id);
      if (discarded.length > 0) generations = omitGenerations(generations, discarded);
    }
    this.update({ generations });
  }

  private removeGeneration(threadId: string) {
    const current = this.findGeneration(threadId);
    if (!current) return;
    const [clientId] = current;
    this.submissions.delete(clientId);
    this.update({ generations: omitGenerations(this.state.generations, [clientId]) });
  }

  private historyChanged(threadId?: string) {
    this.emit({ type: "historyChanged", threadId });
  }
}
