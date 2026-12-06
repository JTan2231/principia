import { access, constants, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import type {
  AppBridge,
  AppEventListener,
  AppRequests,
  AppState,
  ApprovalRequest,
  AshtrayChat,
  ChatSummary,
  ChatTurn,
  Generation,
  Message,
  ModelOption,
  PermissionMode,
  ProjectFolder,
} from "../shared/rpc";
import type { AshtrayDraft } from "../shared/ashtray";
import {
  AshtrayOutputError,
  ashtrayDeveloperInstructions,
  ashtrayImplementationInstructions,
  ashtrayOutputSchema,
  saveAshtrayDraft,
} from "./ashtray";
import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { CollaborationMode } from "./generated/CollaborationMode";
import type { AgentMessageDeltaNotification } from "./generated/v2/AgentMessageDeltaNotification";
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
import { CodexConnectionError, CodexTransport, isObject, type IncomingMessage } from "./transport";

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
  ashtray?: {
    read(threadId: string): Promise<AshtrayChat | null>;
    write(threadId: string, value: AshtrayChat): Promise<void>;
    remove?(threadId: string): Promise<void>;
    saveDraft?(threadId: string, text: string): Promise<AshtrayDraft>;
  };
};
type Params<Method extends keyof AppRequests> = AppRequests[Method]["params"];
type AgentMessage = Extract<ThreadItem, { type: "agentMessage" }>;
type ServerRequest = Extract<IncomingMessage, { type: "request" }>;
type ApprovalItem = Extract<ThreadItem, { type: "commandExecution" | "fileChange" }>;
type FreshChat = { chat: ChatSummary; cwd: string };
type Submission = {
  clientId: string;
  interruptSent: boolean;
  completedItems: Set<string>;
  delegatedTurns: Map<string, string>;
  draftItems?: Map<string, AgentMessage>;
  approvalItems?: Map<string, ApprovalItem>;
  approvals?: Map<string, { request: ApprovalRequest; message: ServerRequest; threadId: string; turnId: string }>;
};

const PAGE_SIZE = 25;
const ASHTRAY_APPROVAL_LABEL = "Approved Ashtray draft.";
const HISTORY_NOTIFICATIONS = new Set([
  "thread/name/updated",
  "thread/archived",
  "thread/unarchived",
  "thread/deleted",
  "thread/reverted",
]);

function summarize(thread: Thread, ashtray = false): ChatSummary {
  return {
    id: thread.id,
    name: thread.name,
    preview: thread.preview,
    updatedAt: thread.updatedAt,
    historyMode: thread.historyMode,
    model: thread.model ?? null,
    reasoningEffort: thread.reasoningEffort ?? null,
    projectId: thread.projectId ?? null,
    ...(ashtray ? { type: "ashtray" } : {}),
  };
}

function projectFolder(project: Project): ProjectFolder | undefined {
  const root = project.roots[0];
  if (project.roots.length === 1 && root && isAbsolute(root.path)) {
    return { id: project.id, name: project.name, path: root.path };
  }
}

async function resolveDirectory(path: string): Promise<string> {
  try {
    if (!isAbsolute(path)) throw new Error();
    const resolved = await realpath(path);
    if (!(await stat(resolved)).isDirectory()) throw new Error();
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

function displayMessage(item: ThreadItem, implementing = false): Message | undefined {
  if (item.type === "agentMessage") {
    return { id: item.id, kind: "assistant", text: item.text };
  }
  if (item.type === "userMessage") {
    return {
      id: item.id,
      kind: "user",
      text: implementing ? ASHTRAY_APPROVAL_LABEL :
        item.content.flatMap((content) => content.type === "text" ? [content.text] : []).join("\n"),
      ...(item.clientId ? { clientId: item.clientId } : {}),
    };
  }
  if (implementing && item.type === "commandExecution") {
    return { id: item.id, kind: "activity", text: activityMarkdown(`Command (${activityStatus(item.status)})`, item.command) };
  }
  if (implementing && item.type === "fileChange") {
    const paths = item.changes.map(change => change.path).join("\n");
    return { id: item.id, kind: "activity", text: activityMarkdown(`File changes (${activityStatus(item.status)})`, paths) };
  }
}

function activityMarkdown(label: string, literal: string) {
  let fenceLength = 3;
  for (const match of literal.matchAll(/~+/g)) {
    fenceLength = Math.max(fenceLength, match[0].length + 1);
  }
  const fence = "~".repeat(fenceLength);
  return `${label}\n\n${fence}\n${literal}\n${fence}`;
}

function activityStatus(status: "inProgress" | "completed" | "failed" | "declined") {
  return status === "inProgress" ? "in progress" : status;
}

function displayTurn(turn: Turn, ashtray?: AshtrayChat | null): ChatTurn {
  const implementing = ashtray?.implementationClientIds?.some(clientId => matchesClient(turn, clientId));
  const messages: Message[] = [];
  for (const item of turn.items) {
    if (ashtray && !implementing && item.type === "agentMessage") continue;
    const message = displayMessage(item, implementing);
    if (message) messages.push(message);
  }
  return { id: turn.id, status: turn.status, messages };
}

function finalDraftText(items: Iterable<ThreadItem>): string | undefined {
  let latest: AgentMessage | undefined;
  let final: AgentMessage | undefined;
  for (const item of items) {
    if (item.type !== "agentMessage") continue;
    latest = item;
    if (item.phase === "final_answer") final = item;
  }
  // Older providers can omit the message phase. In that case only the last
  // assistant item can stand in for the explicitly classified final answer.
  return final?.text ?? (latest?.phase == null ? latest?.text : undefined);
}

function matchesClient(turn: Turn, clientId: string): boolean {
  return turn.items.some((item) => item.type === "userMessage" && item.clientId === clientId);
}

function upsert(messages: Message[], message: Message): Message[] {
  const index = messages.findIndex((current) =>
    current.id === message.id || (message.clientId && current.clientId === message.clientId));
  if (index < 0) return [...messages, message];
  return messages.map((current, i) => i === index ? message : current);
}

function inProgress(generation: Generation | null): boolean {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

export class CodexService implements Omit<AppBridge,
  "subscribe" | "addProjectFolder" | "openChatLink" | "getNewChatDefaults" | "setNewChatDefaults"> {
  private readonly transport: CodexTransport;
  private readonly fresh = new Map<string, FreshChat>();
  private readonly draftSaves = new Map<string, Promise<AshtrayChat>>();
  private state: AppState = { connection: "offline", account: "unknown", generation: null, error: null };
  private connectionAttempt: Promise<AppState> | null = null;
  private closeAttempt: Promise<void> | null = null;
  private loginId: string | null = null;
  private attempted = false;
  private mutating = false;
  private submission: Submission | null = null;

  constructor(private readonly options: Options, private readonly emit: AppEventListener) {
    this.transport = new CodexTransport(options, (message) => this.onMessage(message), (error) => {
      this.fresh.clear();
      this.loginId = null;
      this.submission?.approvalItems?.clear();
      this.submission?.approvals?.clear();
      const generation = this.state.generation;
      this.update({
        connection: "offline",
        account: "unknown",
        generation: generation && inProgress(generation) && generation.phase !== "saving"
          ? { ...generation, phase: "unknown", approvals: undefined,
              error: "Delivery is uncertain. Reconnect to check saved history." }
          : generation,
        error: error.message,
      });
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
    await this.mutate(async () => {
      if (this.loginId || this.state.account === "signedIn") return;
      const result = await this.transport.request("account/login/start", { type: "chatgpt" });
      if (result?.type !== "chatgpt" || typeof result.loginId !== "string" || !result.loginId) {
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
        await this.cancelPendingLogin().catch(() => {});
        throw new Error("Could not open your browser for ChatGPT sign-in.");
      }
    });
  }

  async cancelLogin(): Promise<void> {
    await this.mutate(() => this.cancelPendingLogin());
  }

  async logout(): Promise<AppState> {
    return this.mutate(async () => {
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
      const { data, nextCursor } = await this.transport.request("model/list", {
        cursor, limit: PAGE_SIZE, includeHidden: false,
      });
      for (const { model, displayName, isDefault, defaultReasoningEffort, supportedReasoningEfforts } of data) {
        models.push({
          model, displayName, isDefault, defaultReasoningEffort,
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
    return this.mutate(async () => {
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

  async listChats({ archived, cursor }: Params<"listChats">) {
    const { data, nextCursor } = await this.transport.request("thread/list", {
      archived,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sourceKinds: ["vscode", "appServer"],
      sortKey: "updated_at",
      sortDirection: "desc",
    });
    return {
      data: await Promise.all(data.map(async (thread) => {
        const ashtray = await this.options.ashtray?.read(thread.id);
        return this.withPermissions(summarize(thread, Boolean(ashtray)), ashtray);
      })),
      nextCursor,
    };
  }

  async readChat({ threadId, cursor }: Params<"readChat">) {
    const fresh = this.fresh.get(threadId);
    if (fresh) {
      const ashtray = await this.options.ashtray?.read(threadId);
      return {
        chat: await this.withPermissions(fresh.chat, ashtray),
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
               !(this.state.generation?.threadId === threadId && inProgress(this.state.generation))) {
      const clientId = ashtray.clientId;
      const turn = data.find((item) => matchesClient(item, clientId));
      if (turn?.status === "completed") ashtray = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items));
    }
    return {
      chat: await this.withPermissions(summarize(thread, Boolean(ashtray)), ashtray),
      data: [...data].reverse().map((turn) => displayTurn(turn, ashtray)),
      nextCursor,
      ...(ashtray ? { ashtray } : {}),
    };
  }

  private async withPermissions(chat: ChatSummary, ashtray: AshtrayChat | null | undefined): Promise<ChatSummary> {
    const permissions = ashtray ? ashtray.permissions : await this.options.chatPermissions?.read(chat.id);
    return permissions ? { ...chat, permissions } : chat;
  }

  async send(params: Params<"send">) {
    return this.mutate(() => this.sendMessage(params));
  }

  async approveAshtrayDraft({ threadId, permissions }: Params<"approveAshtrayDraft">) {
    return this.mutate(async () => {
      if (this.state.account !== "signedIn") throw new Error("Sign in before approving the draft.");
      const ashtray = await this.options.ashtray?.read(threadId);
      if (!ashtray?.draft || !ashtray.clientId) throw new Error("This chat has no saved Ashtray draft to approve.");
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

      const text = [
        "Implement the approved Ashtray draft.",
        "## Original request",
        original,
        "## Approved Ashtray draft",
        JSON.stringify(ashtray.draft, null, 2),
      ].join("\n\n");
      return this.submitTurn({
        threadId, projectId: thread.projectId ?? undefined, text,
        model: thread.model ?? undefined, effort: thread.reasoningEffort ?? undefined,
        permissions: implementationPermissions,
      }, ashtray);
    });
  }

  private async sendMessage({ threadId, projectId, text, model, effort, permissions, type }: Params<"send">) {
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
    if (previous?.canRetrySave) throw new Error("Retry saving this chat’s Ashtray draft.");
    if (threadId && this.draftSaves.has(threadId)) throw new Error("Wait for the Ashtray draft to save.");
    const fresh = threadId ? this.fresh.get(threadId) : undefined;
    let assignment: string | null | undefined = projectId;
    if (fresh) assignment = fresh.chat.projectId;
    else if (threadId) assignment = (await this.transport.request("thread/read", { threadId })).thread.projectId;
    return this.submitTurn({
      threadId, projectId: assignment ?? undefined, text, model, effort, permissions,
    }, drafting ? { draft: null } : undefined);
  }

  private async submitTurn(
    { threadId, projectId, text, model, effort, permissions: selectedPermissions }: Params<"send">,
    ashtray?: AshtrayChat,
  ) {
    const folder = projectId ? await this.requireProjectFolder(projectId) : undefined;
    const cwd = folder?.path ?? this.options.cwd;
    const clientId = crypto.randomUUID();
    const implementing = Boolean(ashtray?.draft);
    const drafting = Boolean(ashtray && !implementing);
    const permissions = selectedPermissions ?? "read-only";
    const attempt: AshtrayChat | undefined = ashtray?.draft
      ? { ...ashtray, permissions, implementationClientIds: [...(ashtray.implementationClientIds ?? []), clientId] }
      : drafting ? { draft: null, clientId, permissions } : undefined;
    const ask = permissions === "ask";
    const sandboxPolicy: SandboxPolicy = permissions === "full-access" ? { type: "dangerFullAccess" }
      : ask ? {
        type: "workspaceWrite",
        writableRoots: [cwd],
        networkAccess: false,
        excludeTmpdirEnvVar: false,
        excludeSlashTmp: false,
      } : { type: "readOnly", networkAccess: false };
    this.submission = {
      clientId, interruptSent: false, completedItems: new Set(), delegatedTurns: new Map(),
      ...(drafting ? { draftItems: new Map() } : {}),
      ...(ask ? { approvalItems: new Map(), approvals: new Map() } : {}),
    };
    this.update({ generation: {
      threadId: threadId ?? null,
      turnId: null,
      phase: "sending",
      messages: [{ id: clientId, clientId, kind: "user", text: implementing ? ASHTRAY_APPROVAL_LABEL : text }],
      error: null,
      ...(attempt ? { ashtray: attempt } : {}),
    } });

    try {
      const turnModel = threadId ? model : undefined;
      let collaborationMode: CollaborationMode | undefined;
      if (threadId) {
        const fresh = this.fresh.get(threadId);
        const current = fresh ?? await this.resumeIdle(threadId, cwd, drafting);
        if ((current.chat.projectId ?? null) !== (folder?.id ?? null)) {
          throw new Error("This chat’s project changed. Reopen the chat and try again.");
        }
        if (folder) verifyProjectCwd(current.cwd, folder);
        else if (fresh && current.cwd !== cwd && current.cwd !== await realpath(cwd)) {
          throw new Error("Codex could not use the default working directory. Start a new chat to try again.");
        }
        if (implementing) {
          const effectiveModel = model ?? current.chat.model;
          if (!effectiveModel) throw new Error("Codex could not determine the draft's model.");
          // Resume leaves historical developer instructions in the conversation.
          collaborationMode = { mode: "default", settings: {
            model: effectiveModel,
            reasoning_effort: effort ?? current.chat.reasoningEffort,
            developer_instructions: ashtrayImplementationInstructions,
          } };
        }
      } else {
        threadId = await this.startEmpty(model, drafting, folder);
        this.patchGeneration({ threadId });
      }
      if (folder) await this.checkProjectPath(folder.path);
      if (attempt) await this.options.ashtray!.write(threadId, attempt);
      else if (selectedPermissions) await this.options.chatPermissions?.write(threadId, selectedPermissions);
      if (this.state.generation?.phase === "stopping") {
        this.patchGeneration({ phase: "interrupted" });
        this.submission = null;
        return { threadId };
      }
      const { turn } = await this.transport.request("turn/start", {
        threadId,
        model: collaborationMode ? undefined : turnModel,
        effort: collaborationMode ? undefined : effort,
        collaborationMode,
        sandboxPolicy,
        approvalPolicy: ask ? "on-request" : "never",
        approvalsReviewer: ask ? "user" : undefined,
        clientUserMessageId: clientId,
        input: [{ type: "text", text, text_elements: [] }],
        outputSchema: drafting ? ashtrayOutputSchema : undefined,
      });
      if (this.submission?.clientId === clientId) await this.handleTurn(threadId, turn);
      return { threadId };
    } catch (error) {
      if (this.submission?.clientId === clientId) {
        const phase = error instanceof CodexConnectionError ? "unknown" : "failed";
        this.patchGeneration({
          phase,
          approvals: undefined,
          error: phase === "unknown"
            ? "Delivery is uncertain. Reconnect to check saved history."
            : this.errorMessage(error),
        });
        if (phase === "failed") this.submission = null;
      }
      throw error;
    }
  }

  async respondToApproval({ id, decision }: Params<"respondToApproval">): Promise<void> {
    const approvals = this.submission?.approvals;
    const phase = this.state.generation?.phase;
    const pending = approvals?.get(id);
    if (!approvals || !pending || (phase !== "sending" && phase !== "running")) {
      throw new Error("This approval request is no longer pending.");
    }
    pending.message.respond({ result: { decision } });
    approvals.delete(id);
    this.updateApprovals();
  }

  async stop(): Promise<void> {
    const generation = this.state.generation;
    if (!generation || !inProgress(generation) || generation.phase === "saving") return;
    this.patchGeneration({ phase: "stopping", error: null });
    await this.interrupt();
  }

  async retryAshtraySave({ threadId }: Params<"retryAshtraySave">): Promise<void> {
    await this.mutate(async () => {
      const ashtray = await this.options.ashtray?.read(threadId);
      if (!ashtray?.clientId || !ashtray.canRetrySave) throw new Error("This chat has no Ashtray save to retry.");
      const turn = await this.completedDraftTurn(threadId, ashtray.clientId);
      if (!turn) throw new Error("Could not find the completed Ashtray response.");
      const result = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items), true);
      if (this.state.generation?.threadId === threadId) this.patchGeneration({ ashtray: result });
      this.historyChanged(threadId);
    });
  }

  async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    await this.mutate(async () => {
      const title = name.trim();
      if (!title) throw new Error("Enter a chat name.");
      await this.transport.request("thread/name/set", { threadId, name: title });
      const fresh = this.fresh.get(threadId);
      if (fresh) fresh.chat = { ...fresh.chat, name: title };
      this.historyChanged(threadId);
    });
  }

  async archiveChat({ threadId }: Params<"archiveChat">): Promise<void> {
    await this.removeOrRestore("thread/archive", threadId);
  }

  async restoreChat({ threadId }: Params<"restoreChat">): Promise<void> {
    await this.removeOrRestore("thread/unarchive", threadId);
  }

  async deleteChat({ threadId }: Params<"deleteChat">): Promise<void> {
    await this.removeOrRestore("thread/delete", threadId);
  }

  async branchChat({ threadId, beforeTurnId }: Params<"branchChat">) {
    return this.mutate(async () => {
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
    await this.mutate(async () => {
      if (await this.options.ashtray?.read(threadId)) throw new Error("Ashtray drafting chats do not support removing turns.");
      const { thread } = await this.transport.request("thread/read", { threadId });
      if (thread.historyMode !== "paginated") {
        throw new Error("This saved chat does not support removing later turns.");
      }
      await this.resumeIdle(threadId, thread.projectId ? undefined : this.options.cwd);
      await this.transport.request("thread/revert", { threadId, beforeTurnId });
      if (this.state.generation?.threadId === threadId) this.update({ generation: null });
      this.historyChanged(threadId);
    });
  }

  close(): Promise<void> {
    this.closeAttempt ??= this.shutdown();
    return this.closeAttempt;
  }

  private async shutdown(): Promise<void> {
    if (inProgress(this.state.generation) && this.state.generation?.phase !== "saving") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          this.stop(),
          new Promise<void>((resolve) => { timer = setTimeout(resolve, 500); }),
        ]);
      } catch {
        // Closing the transport still ends the local session.
      } finally {
        clearTimeout(timer);
      }
    }
    await Promise.all(this.draftSaves.values());
    await this.transport.close();
  }

  private async connect(): Promise<AppState> {
    this.update({ connection: "connecting", error: null });
    try {
      await this.transport.connect();
    } catch (error) {
      this.update({ connection: "offline", account: "unknown", error: this.errorMessage(error) });
      return this.state;
    }
    try {
      await this.refreshAccount();
    } catch (error) {
      this.update({ account: "unknown", error: this.errorMessage(error) });
    }
    await this.recoverUnknownTurn();
    if (this.state.connection === "connecting") {
      this.update({ connection: "ready" });
      this.historyChanged();
    }
    return this.state;
  }

  private async recoverUnknownTurn(): Promise<void> {
    const generation = this.state.generation;
    if (generation?.phase !== "unknown" || !generation.threadId) return;
    const { threadId, turnId } = generation;
    const clientId = this.submission?.clientId;
    try {
      const { data } = await this.listTurns(threadId);
      const turn = data.find((current) => current.id === turnId || (clientId && matchesClient(current, clientId)));
      if (this.state.generation !== generation) return;
      if (turn && turn.status !== "inProgress") {
        await this.handleTurn(threadId, turn);
      } else if (!turn && generation.ashtray?.draft) {
        this.submission = null;
        this.patchGeneration({
          phase: "failed",
          error: "No implementation turn was found in this chat. Check the log before approving again.",
        });
      }
    } catch {
      // An unmaterialized thread can disappear after a process exits.
      // Keep the uncertain result visible until the user chooses what to send next.
    }
  }

  private async mutate<Result>(action: () => Promise<Result>): Promise<Result> {
    if (this.closeAttempt) throw new CodexConnectionError("Codex is closing.");
    if (this.state.connection !== "ready") throw new CodexConnectionError("Reconnect to Codex first.");
    if (this.mutating || inProgress(this.state.generation) || this.draftSaves.size) {
      throw new Error("Wait for the current Codex operation to finish.");
    }
    this.mutating = true;
    try {
      return await action();
    } finally {
      this.mutating = false;
    }
  }

  private async checkProjectPath(path: string): Promise<void> {
    if (await resolveDirectory(path) !== path) throw unavailableFolder(path);
  }

  private async requireProjectFolder(projectId: string): Promise<ProjectFolder> {
    const { project } = await this.transport.request("project/read", { projectId });
    const folder = projectFolder(project);
    if (!folder) throw new Error("This project needs one local folder before you can use it in a chat.");
    await this.checkProjectPath(folder.path);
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

  private async findClientTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      const { data, nextCursor } = await this.listTurns(threadId, cursor);
      const turn = data.find(candidate => matchesClient(candidate, clientId));
      if (turn) return turn;
      if (!nextCursor) return;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a history cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
  }

  private async previousTurn(threadId: string, beforeTurnId: string): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    let found = false;
    do {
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
  }

  private async removeOrRestore(method: "thread/archive" | "thread/unarchive" | "thread/delete", threadId: string) {
    await this.mutate(async () => {
      await this.transport.request(method, { threadId });
      if (method === "thread/delete") {
        await Promise.allSettled([
          this.options.ashtray?.remove?.(threadId),
          this.options.chatPermissions?.remove(threadId),
        ]);
      }
      this.fresh.delete(threadId);
      if (method !== "thread/unarchive" && this.state.generation?.threadId === threadId) {
        this.update({ generation: null });
      }
      this.historyChanged(threadId);
    });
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

  private async interrupt(): Promise<void> {
    const generation = this.state.generation;
    const submission = this.submission;
    if (!generation?.threadId || !generation.turnId || !submission || submission.interruptSent) return;
    submission.interruptSent = true;
    try {
      await Promise.all([
        this.transport.request("turn/interrupt", { threadId: generation.threadId, turnId: generation.turnId }),
        ...[...submission.delegatedTurns].map(([threadId, turnId]) => this.interruptDelegate(threadId, turnId)),
      ]);
    } catch (error) {
      if (this.submission === submission && this.state.generation?.phase === "stopping") {
        submission.interruptSent = false;
        this.patchGeneration({ phase: "running", error: this.errorMessage(error) });
      }
      throw error;
    }
  }

  private async interruptDelegate(threadId: string, turnId: string) {
    // Delegated turns can finish while the interrupt is in flight.
    await this.transport.request("turn/interrupt", { threadId, turnId }).catch(() => {});
  }

  private onMessage(message: IncomingMessage) {
    if (message.type === "request") {
      if (!this.requestApproval(message)) this.rejectServerRequest(message);
      return;
    }
    const { method, params } = message;
    if (!isObject(params)) return;

    if (method === "account/login/completed") {
      if (typeof params.loginId === "string" && params.loginId === this.loginId && typeof params.success === "boolean") {
        void this.finishLogin(params.loginId, params.success);
      }
    } else if (method === "account/updated" && this.state.connection === "ready" && !this.loginId) {
      void this.refreshAccount().catch(() => {});
    } else if (method === "thread/closed" && typeof params.threadId === "string") {
      this.fresh.delete(params.threadId);
    } else if (method === "project/changed") {
      this.emit({ type: "projectsChanged" });
    } else if (method === "thread/project/updated" && typeof params.threadId === "string" &&
               (typeof params.projectId === "string" || params.projectId === null)) {
      const fresh = this.fresh.get(params.threadId);
      if (fresh) fresh.chat = { ...fresh.chat, projectId: params.projectId };
      this.historyChanged(params.threadId);
    } else if (method === "serverRequest/resolved") {
      for (const [id, pending] of this.submission?.approvals ?? []) {
        if (pending.message.id !== params.requestId) continue;
        this.submission?.approvals?.delete(id);
        this.updateApprovals();
        break;
      }
    } else if (method === "turn/started" || method === "turn/completed") {
      const { threadId, turn } = params as TurnStartedNotification;
      void this.handleTurn(threadId, turn);
    } else if (method === "item/started" || method === "item/completed") {
      const { threadId, turnId, item } = params as ItemStartedNotification | ItemCompletedNotification;
      const approvalItems = this.submission?.approvalItems;
      if (approvalItems && (this.matchesGeneration(threadId, turnId) ||
          this.submission?.delegatedTurns.get(threadId) === turnId) &&
          (item.type === "commandExecution" || item.type === "fileChange")) {
        const key = `${threadId}/${turnId}/${item.id}`;
        if (method === "item/started") approvalItems.set(key, item);
        else approvalItems.delete(key);
      }
      if (!this.matchesGeneration(threadId, turnId) || !this.submission) return;
      if (this.submission.draftItems && item.type === "agentMessage") {
        if (method === "item/completed") this.submission.draftItems.set(item.id, item);
        return;
      }
      const displayed = displayMessage(item, Boolean(this.state.generation?.ashtray?.draft));
      if (displayed && this.state.generation) {
        const previous = this.state.generation.messages.find((current) => current.id === displayed.id);
        if (method === "item/started" && previous) return;
        if (method === "item/completed") this.submission.completedItems.add(displayed.id);
        this.patchGeneration({ turnId, messages: upsert(this.state.generation.messages, displayed) });
      }
    } else if (method === "item/agentMessage/delta") {
      const { threadId, turnId, itemId, delta } = params as AgentMessageDeltaNotification;
      const generation = this.state.generation;
      if (!generation || !this.matchesGeneration(threadId, turnId)) return;
      if (this.submission?.draftItems) return;
      if (this.submission?.completedItems.has(itemId)) return;
      const previous = generation.messages.find((item) => item.id === itemId);
      this.patchGeneration({
        turnId,
        messages: upsert(generation.messages, { id: itemId, kind: "assistant", text: (previous?.text ?? "") + delta }),
      });
    } else if (HISTORY_NOTIFICATIONS.has(method)) {
      const threadId = typeof params.threadId === "string" ? params.threadId
        : isObject(params.thread) && typeof params.thread.id === "string" ? params.thread.id : undefined;
      if (method === "thread/deleted" && threadId) this.fresh.delete(threadId);
      this.historyChanged(threadId);
    }
  }

  private async handleTurn(threadId: string, turn: Turn) {
    const generation = this.state.generation;
    const submission = this.submission;
    const terminal = turn.status !== "inProgress";
    if (terminal) this.fresh.delete(threadId);
    if (!generation || !submission || !this.matchesGeneration(threadId, turn.id)) {
      if (submission && generation?.turnId && turn.rootTurnId === generation.turnId &&
          threadId !== generation.threadId) {
        if (!terminal) {
          submission.delegatedTurns.set(threadId, turn.id);
          if (generation.phase === "stopping") void this.interruptDelegate(threadId, turn.id);
        } else {
          if (submission.delegatedTurns.get(threadId) === turn.id) submission.delegatedTurns.delete(threadId);
          let cleared = false;
          for (const [id, approval] of submission.approvals ?? []) {
            if (approval.threadId === threadId && approval.turnId === turn.id) {
              submission.approvals?.delete(id);
              cleared = true;
            }
          }
          if (cleared) this.updateApprovals();
        }
        return;
      }
      if (terminal) this.historyChanged(threadId);
      return;
    }
    let messages = generation.messages;
    for (const item of turn.items) {
      if (submission.draftItems && item.type === "agentMessage") {
        if (terminal && !submission.draftItems.has(item.id)) submission.draftItems.set(item.id, item);
        continue;
      }
      if (!terminal && submission.completedItems.has(item.id)) continue;
      const message = displayMessage(item, Boolean(generation.ashtray?.draft));
      if (message) messages = upsert(messages, message);
    }
    if (terminal) {
      this.submission = null;
      for (const { request, message } of submission.approvals?.values() ?? []) {
        if (request.delegated) this.rejectServerRequest(message);
      }
    }
    if (turn.status === "completed" && generation.ashtray && submission.draftItems) {
      this.patchGeneration({ turnId: turn.id, phase: "saving", messages, error: null, approvals: undefined });
      // Notifications can omit turn items. Completed item events carry the
      // full text, while a recovered turn can supply it from saved history.
      const output = finalDraftText(submission.draftItems.values());
      const ashtray = await this.completeDraft(threadId, generation.ashtray, output);
      this.patchGeneration({ phase: "completed", ashtray });
      this.historyChanged(threadId);
      return;
    }
    const phase = turn.status === "inProgress"
      ? generation.phase === "stopping" ? "stopping" : "running"
      : turn.status;
    this.patchGeneration({
      turnId: turn.id, phase, messages, error: turn.error?.message ?? null,
      ...(terminal ? { approvals: undefined } : {}),
    });
    if (terminal) this.historyChanged(threadId);
    if (phase === "stopping") void this.interrupt().catch(() => {});
  }

  private completeDraft(threadId: string, attempt: AshtrayChat, output: string | undefined, retry = false): Promise<AshtrayChat> {
    const pending = this.draftSaves.get(threadId);
    if (pending) return pending;
    const storage = this.options.ashtray!;
    const save = (async () => {
      const result = { draft: null, clientId: attempt.clientId, permissions: attempt.permissions };
      try {
        const current = await storage.read(threadId);
        if (!current || current.clientId !== attempt.clientId || current.draft || (current.error && !retry)) {
          return current ?? { ...result, error: "Could not find the Ashtray drafting chat." };
        }
        if (!output?.trim()) throw new AshtrayOutputError("Codex did not return an Ashtray draft.");
        const draft = await (storage.saveDraft ?? saveAshtrayDraft)(threadId, output);
        const completed = { ...result, draft };
        await storage.write(threadId, completed);
        return completed;
      } catch (error) {
        const failed = {
          ...result,
          error: this.errorMessage(error),
          canRetrySave: !(error instanceof AshtrayOutputError),
        };
        await storage.write(threadId, failed).catch(() => {});
        return failed;
      }
    })().finally(() => this.draftSaves.delete(threadId));
    this.draftSaves.set(threadId, save);
    return save;
  }

  private matchesGeneration(threadId: string, turnId: string): boolean {
    const generation = this.state.generation;
    return Boolean(this.submission && generation?.threadId === threadId && (!generation.turnId || generation.turnId === turnId));
  }

  private requestApproval(message: ServerRequest): boolean {
    const { method, params } = message;
    const submission = this.submission;
    const generation = this.state.generation;
    const rootId = generation?.threadId;
    if (!submission?.approvals || !rootId || (generation.phase !== "sending" && generation.phase !== "running") ||
        !isObject(params) || typeof params.threadId !== "string" || typeof params.turnId !== "string") return false;
    const delegated = params.threadId !== rootId && submission.delegatedTurns.get(params.threadId) === params.turnId;
    if (!delegated && !this.matchesGeneration(params.threadId, params.turnId)) return false;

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
    } else if (method === "item/fileChange/requestApproval" && item?.type === "fileChange" && item.changes.length) {
      const detail = item.changes.map(({ path, kind, diff }) => {
        const target = kind.type === "update" && kind.move_path ? `${path} → ${kind.move_path}` : path;
        return `${target}\n${diff}`;
      }).join("\n\n");
      request = { id, kind: "file", detail, reason };
    } else {
      return false;
    }
    if (delegated) request.delegated = true;
    submission.approvals.set(id, { request, message, threadId: params.threadId, turnId: params.turnId });
    this.updateApprovals();
    return true;
  }

  private updateApprovals() {
    const approvals = this.submission?.approvals;
    this.patchGeneration({ approvals: approvals?.size ? [...approvals.values()].map(value => value.request) : undefined });
  }

  private rejectServerRequest(message: ServerRequest) {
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
        message.respond({ error: { code: -32601, message: "Method not found" } });
    }
  }

  private update(change: Partial<AppState>) {
    this.state = { ...this.state, ...change };
    this.emit({ type: "state", state: this.state });
  }

  private patchGeneration(change: Partial<Generation>) {
    if (this.state.generation) this.update({ generation: { ...this.state.generation, ...change } });
  }

  private historyChanged(threadId?: string) {
    this.emit({ type: "historyChanged", threadId });
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : "Codex could not complete the operation.";
  }
}
