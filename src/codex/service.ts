import type {
  AppBridge,
  AppEventListener,
  AppRequests,
  AppState,
  ChatSummary,
  ChatTurn,
  Generation,
  Message,
  ModelOption,
} from "../shared/rpc";
import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { AgentMessageDeltaNotification } from "./generated/v2/AgentMessageDeltaNotification";
import type { CommandExecutionRequestApprovalResponse } from "./generated/v2/CommandExecutionRequestApprovalResponse";
import type { FileChangeRequestApprovalResponse } from "./generated/v2/FileChangeRequestApprovalResponse";
import type { ItemCompletedNotification } from "./generated/v2/ItemCompletedNotification";
import type { ItemStartedNotification } from "./generated/v2/ItemStartedNotification";
import type { McpServerElicitationRequestResponse } from "./generated/v2/McpServerElicitationRequestResponse";
import type { PermissionsRequestApprovalResponse } from "./generated/v2/PermissionsRequestApprovalResponse";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import type { TurnStartedNotification } from "./generated/v2/TurnStartedNotification";
import { CodexConnectionError, CodexTransport, isObject, type IncomingMessage } from "./transport";

type Options = { binary: string; codexHome: string; cwd: string; openSignInUrl: (url: string) => void };
type Params<Method extends keyof AppRequests> = AppRequests[Method]["params"];
type Submission = { clientId: string; interruptSent: boolean; completedItems: Set<string> };

const PAGE_SIZE = 25;
const HISTORY_NOTIFICATIONS = new Set([
  "thread/name/updated",
  "thread/archived",
  "thread/unarchived",
  "thread/deleted",
  "thread/reverted",
]);

function summarize(thread: Thread): ChatSummary {
  return {
    id: thread.id,
    name: thread.name,
    preview: thread.preview,
    updatedAt: thread.updatedAt,
    historyMode: thread.historyMode,
    model: thread.model ?? null,
  };
}

function displayMessage(item: ThreadItem): Message | undefined {
  if (item.type === "agentMessage") {
    return { id: item.id, kind: "assistant", text: item.text };
  }
  if (item.type === "userMessage") {
    return {
      id: item.id,
      kind: "user",
      text: item.content.flatMap((content) => content.type === "text" ? [content.text] : []).join("\n"),
      ...(item.clientId ? { clientId: item.clientId } : {}),
    };
  }
}

function displayTurn(turn: Turn): ChatTurn {
  const messages: Message[] = [];
  for (const item of turn.items) {
    const message = displayMessage(item);
    if (message) messages.push(message);
  }
  return { id: turn.id, status: turn.status, messages };
}

function upsert(messages: Message[], message: Message): Message[] {
  const index = messages.findIndex((current) =>
    current.id === message.id || (message.clientId && current.clientId === message.clientId));
  if (index < 0) return [...messages, message];
  return messages.map((current, i) => i === index ? message : current);
}

function inProgress(generation: Generation | null): boolean {
  return generation?.phase === "sending" || generation?.phase === "running" || generation?.phase === "stopping";
}

export class CodexService implements Omit<AppBridge, "subscribe"> {
  private readonly transport: CodexTransport;
  private readonly fresh = new Map<string, ChatSummary>();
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
      const generation = this.state.generation;
      this.update({
        connection: "offline",
        account: "unknown",
        generation: generation && inProgress(generation)
          ? { ...generation, phase: "unknown", error: "Delivery is uncertain. Reconnect to check saved history." }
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
      for (const { model, displayName, isDefault, defaultReasoningEffort } of data) {
        models.push({ model, displayName, isDefault, defaultReasoningEffort });
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a model catalog cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return models;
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
    return { data: data.map(summarize), nextCursor };
  }

  async readChat({ threadId, cursor }: Params<"readChat">) {
    const fresh = this.fresh.get(threadId);
    if (fresh) return { chat: fresh, data: [], nextCursor: null };
    const [{ thread }, { data, nextCursor }] = await Promise.all([
      this.transport.request("thread/read", { threadId }),
      this.listTurns(threadId, cursor),
    ]);
    return { chat: summarize(thread), data: [...data].reverse().map(displayTurn), nextCursor };
  }

  async send({ threadId, text, model, effort }: Params<"send">) {
    return this.mutate(async () => {
      if (this.state.account !== "signedIn") throw new Error("Sign in before sending a message.");
      if (!text.trim()) throw new Error("Enter a message.");
      const clientId = crypto.randomUUID();
      this.submission = { clientId, interruptSent: false, completedItems: new Set() };
      this.update({ generation: {
        threadId: threadId ?? null,
        turnId: null,
        phase: "sending",
        messages: [{ id: clientId, clientId, kind: "user", text }],
        error: null,
      } });

      try {
        const turnModel = threadId ? model : undefined;
        if (threadId) {
          if (!this.fresh.has(threadId)) await this.resumeIdle(threadId);
        } else {
          threadId = await this.startEmpty(model);
          this.patchGeneration({ threadId });
        }
        if (this.state.generation?.phase === "stopping") {
          this.patchGeneration({ phase: "interrupted" });
          this.submission = null;
          return { threadId };
        }
        const { turn } = await this.transport.request("turn/start", {
          threadId,
          model: turnModel,
          effort: turnModel ? effort : undefined,
          clientUserMessageId: clientId,
          input: [{ type: "text", text, text_elements: [] }],
        });
        if (this.submission?.clientId === clientId) this.handleTurn(threadId, turn);
        return { threadId };
      } catch (error) {
        if (this.submission?.clientId === clientId) {
          const phase = error instanceof CodexConnectionError ? "unknown" : "failed";
          this.patchGeneration({
            phase,
            error: phase === "unknown"
              ? "Delivery is uncertain. Reconnect to check saved history."
              : this.errorMessage(error),
          });
          if (phase === "failed") this.submission = null;
        }
        throw error;
      }
    });
  }

  async stop(): Promise<void> {
    const generation = this.state.generation;
    if (!generation || !inProgress(generation)) return;
    this.patchGeneration({ phase: "stopping", error: null });
    await this.interrupt();
  }

  async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    await this.mutate(async () => {
      const title = name.trim();
      if (!title) throw new Error("Enter a chat name.");
      await this.transport.request("thread/name/set", { threadId, name: title });
      const fresh = this.fresh.get(threadId);
      if (fresh) this.fresh.set(threadId, { ...fresh, name: title });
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
      const previous = await this.previousTurn(threadId, beforeTurnId);
      if (!previous) return { threadId: await this.startEmpty() };
      const { thread } = await this.transport.request("thread/fork", {
        threadId,
        lastTurnId: previous.id,
        cwd: this.options.cwd,
        sandbox: "read-only",
        approvalPolicy: "never",
        excludeTurns: true,
        ephemeral: false,
      });
      this.historyChanged(thread.id);
      return { threadId: thread.id };
    });
  }

  async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    await this.mutate(async () => {
      const { thread } = await this.transport.request("thread/read", { threadId });
      if (thread.historyMode !== "paginated") {
        throw new Error("This saved chat does not support removing later turns.");
      }
      await this.resumeIdle(threadId);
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
    if (inProgress(this.state.generation)) {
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
      const turn = data.find((current) => current.id === turnId || (clientId && current.items.some(
        (item) => item.type === "userMessage" && item.clientId === clientId,
      )));
      if (turn && turn.status !== "inProgress" && this.state.generation === generation) {
        this.handleTurn(threadId, turn);
      }
    } catch {
      // An unmaterialized thread can disappear after a process exits.
      // Keep the uncertain result visible until the user chooses what to send next.
    }
  }

  private async mutate<Result>(action: () => Promise<Result>): Promise<Result> {
    if (this.closeAttempt) throw new CodexConnectionError("Codex is closing.");
    if (this.state.connection !== "ready") throw new CodexConnectionError("Reconnect to Codex first.");
    if (this.mutating || inProgress(this.state.generation)) {
      throw new Error("Wait for the current Codex operation to finish.");
    }
    this.mutating = true;
    try {
      return await action();
    } finally {
      this.mutating = false;
    }
  }

  private async startEmpty(model?: string): Promise<string> {
    const { thread } = await this.transport.request("thread/start", {
      model,
      cwd: this.options.cwd,
      ephemeral: false,
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    this.fresh.set(thread.id, summarize(thread));
    return thread.id;
  }

  private async resumeIdle(threadId: string): Promise<void> {
    const { thread } = await this.transport.request("thread/resume", {
      threadId,
      cwd: this.options.cwd,
      excludeTurns: true,
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    if (thread.status.type === "active") throw new Error("This chat already has an active turn.");
  }

  private async listTurns(threadId: string, cursor?: string) {
    return this.transport.request("thread/turns/list", {
      threadId, cursor, limit: PAGE_SIZE, sortDirection: "desc", itemsView: "full",
    });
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
      await this.transport.request("turn/interrupt", { threadId: generation.threadId, turnId: generation.turnId });
    } catch (error) {
      if (this.submission === submission && this.state.generation?.phase === "stopping") {
        submission.interruptSent = false;
        this.patchGeneration({ phase: "running", error: this.errorMessage(error) });
      }
      throw error;
    }
  }

  private onMessage(message: IncomingMessage) {
    if (message.type === "request") {
      this.rejectServerRequest(message);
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
    } else if (method === "turn/started" || method === "turn/completed") {
      const { threadId, turn } = params as TurnStartedNotification;
      this.handleTurn(threadId, turn);
    } else if (method === "item/started" || method === "item/completed") {
      const { threadId, turnId, item } = params as ItemStartedNotification | ItemCompletedNotification;
      if (!this.matchesGeneration(threadId, turnId) || !this.submission) return;
      const displayed = displayMessage(item);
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

  private handleTurn(threadId: string, turn: Turn) {
    const generation = this.state.generation;
    if (turn.status !== "inProgress") {
      this.fresh.delete(threadId);
      this.historyChanged(threadId);
    }
    if (!generation || !this.matchesGeneration(threadId, turn.id)) return;
    let messages = generation.messages;
    for (const item of turn.items) {
      if (turn.status === "inProgress" && this.submission?.completedItems.has(item.id)) continue;
      const message = displayMessage(item);
      if (message) messages = upsert(messages, message);
    }
    const phase = turn.status === "inProgress"
      ? generation.phase === "stopping" ? "stopping" : "running"
      : turn.status;
    if (turn.status !== "inProgress") this.submission = null;
    this.patchGeneration({ turnId: turn.id, phase, messages, error: turn.error?.message ?? null });
    if (phase === "stopping") void this.interrupt().catch(() => {});
  }

  private matchesGeneration(threadId: string, turnId: string): boolean {
    const generation = this.state.generation;
    return Boolean(this.submission && generation?.threadId === threadId && (!generation.turnId || generation.turnId === turnId));
  }

  private rejectServerRequest(message: Extract<IncomingMessage, { type: "request" }>) {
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
