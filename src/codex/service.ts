import type { AppBridge, AppEventListener, AppState, AshtrayChat, Generation, ModelOption, ProjectFolder } from "../shared/rpc";
import { settleActivity } from "./activity";
import { AshtrayApprovals } from "./ashtray-approvals";
import { AshtrayRevisions } from "./ashtray-revisions";
import { completeAshtrayDraft, finalDraftText } from "./ashtray";
import { ChatHistory, inProgress } from "./chat-history";
import { CodexConnectionError } from "./connection-error";
import type { Thread } from "./generated/v2/Thread";
import { CodexProjects, resolveDirectory, verifyProjectCwd } from "./projects";
import type { CodexServiceOptions, FreshChat, Params, Submission } from "./service-types";
import { matchesClient } from "./transcript";
import { CodexTransport, isObject } from "./transport";
import { TurnEvents } from "./turn-events";
import { errorMessage, TurnSubmission } from "./turn-submission";

const PAGE_SIZE = 25;
const RETAINED_TURNS = 10;
const ACCOUNT_OPERATION = Symbol("account operation");
const PROJECT_OPERATION = Symbol("project operation");

function omitGenerations(generations: AppState["generations"], clientIds: string[]): AppState["generations"] {
  const omitted = new Set(clientIds);
  return Object.fromEntries(Object.entries(generations).filter(([id]) => !omitted.has(id)));
}

export class CodexService implements Omit<AppBridge,
  "subscribe" | "addProjectFolder" | "openChatLink" | "getNewChatDefaults" | "setNewChatDefaults" | "getAshtrayGuidelines" | "setAshtrayGuidelines" |
  "getManagedCiOptions" | "listManagedCi" | "managedCiAction" |
  "listTeleteConfigs" | "loadTeleteConfig" | "saveTeleteConfig" | "startTeleteDryRun" | "cancelTeleteDryRun"> {
  private readonly transport: CodexTransport;
  private readonly projects: CodexProjects;
  private readonly history: ChatHistory;
  private readonly ashtrayApprovals: AshtrayApprovals;
  private readonly turnEvents: TurnEvents;
  private readonly turnSubmission: TurnSubmission;
  private readonly fresh = new Map<string, FreshChat>();
  private readonly draftSaves = new Map<string, Promise<AshtrayChat>>();
  private readonly revisions: AshtrayRevisions;
  private readonly submissions = new Map<string, Submission>();
  private readonly mutating = new Set<string | symbol>();
  private state: AppState = { connection: "offline", account: "unknown", generations: {}, error: null };
  private connectionAttempt: Promise<AppState> | null = null;
  private closeAttempt: Promise<void> | null = null;
  private managedRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
  private loginId: string | null = null;
  private attempted = false;

  constructor(private readonly options: CodexServiceOptions, private readonly emit: AppEventListener) {
    this.transport = new CodexTransport(options, message => this.turnEvents.receive(message), error => this.disconnect(error));
    this.projects = new CodexProjects(this.transport);
    this.ashtrayApprovals = new AshtrayApprovals((threadId, matches) => this.history.findTurn(threadId, matches));
    this.history = new ChatHistory({
      settings: options, transport: this.transport, projects: this.projects, fresh: this.fresh, draftSaves: this.draftSaves,
      ashtrayApprovals: this.ashtrayApprovals,
      findGeneration: threadId => this.findGeneration(threadId),
      patchGeneration: (clientId, change) => this.patchGeneration(clientId, change),
      removeGeneration: threadId => this.removeGeneration(threadId),
      clearRevision: threadId => this.revisions.clear(threadId),
      historyChanged: threadId => this.historyChanged(threadId),
      completeDraft: (threadId, attempt, output) => this.completeDraft(threadId, attempt, output),
    });
    this.revisions = new AshtrayRevisions({
      transport: this.transport,
      ashtray: options.ashtray, readAshtrayGuidelines: options.readAshtrayGuidelines,
      findTurn: (threadId, clientId) => this.history.findClientTurn(threadId, clientId),
      checkCwd: source => this.checkRevisionCwd(source),
      publish: ashtrayRevisions => this.update({ ashtrayRevisions }),
      promote: (threadId, ashtray) => {
        const generation = this.findGeneration(threadId);
        if (generation) this.patchGeneration(generation[0], { ashtray });
        this.historyChanged(threadId);
      },
    });
    this.turnEvents = new TurnEvents({
      submissions: this.submissions, fresh: this.fresh, revisions: this.revisions,
      ashtrayApprovals: this.ashtrayApprovals,
      emit: event => this.emit(event),
      getGeneration: clientId => this.getGeneration(clientId),
      findGeneration: threadId => this.findGeneration(threadId),
      patchGeneration: (clientId, change) => this.patchGeneration(clientId, change),
      historyChanged: threadId => this.historyChanged(threadId),
      interrupt: clientId => this.interrupt(clientId),
      interruptDelegate: (threadId, turnId) => this.interruptDelegate(threadId, turnId),
      completeDraft: (threadId, attempt, output) => this.completeDraft(threadId, attempt, output),
      finishImplementation: (threadId, clientId, completed) => options.managedCi?.finish(threadId, clientId, completed),
      notifyAccount: (method, params) => this.notifyAccount(method, params),
    });
    this.turnSubmission = new TurnSubmission({
      settings: options, transport: this.transport, projects: this.projects, history: this.history,
      fresh: this.fresh, draftSaves: this.draftSaves, submissions: this.submissions,
      ashtrayApprovals: this.ashtrayApprovals,
      state: () => this.state,
      getGeneration: clientId => this.getGeneration(clientId),
      findGeneration: threadId => this.findGeneration(threadId),
      registerSubmission: (submission, generation, previous) => this.registerSubmission(submission, generation, previous),
      patchGeneration: (clientId, change) => this.patchGeneration(clientId, change),
      historyChanged: threadId => this.historyChanged(threadId),
      completeDraft: (threadId, attempt, output) => this.completeDraft(threadId, attempt, output),
      handleTurn: (threadId, turn) => this.turnEvents.handleTurn(threadId, turn),
    });
  }

  private disconnect(error: CodexConnectionError) {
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

  listProjects(): Promise<ProjectFolder[]> {
    return this.projects.listProjects();
  }

  addProjectFolder(path: string): Promise<ProjectFolder> {
    return this.mutate(PROJECT_OPERATION, () => this.projects.addProjectFolder(path));
  }

  listChats(params: Params<"listChats">) {
    return this.history.listChats(params);
  }

  readChat(params: Params<"readChat">) {
    return this.history.readChat(params);
  }

  send(params: Params<"send">) {
    return this.mutate(params.threadId, () => this.turnSubmission.sendMessage(params));
  }

  async managedCiProjectPath(projectId: string): Promise<string> {
    return (await this.projects.requireFolder(projectId)).path;
  }

  approveAshtrayDraft(params: Params<"approveAshtrayDraft">) {
    return this.mutate(params.threadId, async () => {
      const result = await this.turnSubmission.approveAshtrayDraft(params);
      this.revisions.retainActivity(params.threadId);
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
    const folder = source.projectId ? await this.projects.requireFolder(source.projectId) : undefined;
    const cwd = await resolveDirectory(source.cwd);
    if (folder) verifyProjectCwd(cwd, folder);
    return cwd;
  }

  respondToApproval(params: Params<"respondToApproval">): Promise<void> {
    return this.turnEvents.respondToApproval(params);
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
      const turn = await this.history.completedDraftTurn(threadId, ashtray.clientId);
      if (!turn) throw new Error("Could not find the completed Ashtray response.");
      const result = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items), true);
      const current = this.findGeneration(threadId);
      if (current) this.patchGeneration(current[0], { ashtray: result });
      this.historyChanged(threadId);
    });
  }

  renameChat(params: Params<"renameChat">): Promise<void> {
    return this.mutate(params.threadId, () => this.history.renameChat(params));
  }

  deleteChat({ threadId }: Params<"deleteChat">): Promise<void> {
    return this.mutate(threadId, () => this.history.deleteChat(threadId));
  }

  branchChat(params: Params<"branchChat">) {
    return this.mutate(params.threadId, () => this.history.branchChat(params));
  }

  revertChat(params: Params<"revertChat">): Promise<void> {
    return this.mutate(params.threadId, () => this.history.revertChat(params));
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
        const turn = await this.history.findClientTurn(threadId, clientId).catch(() => null);
        if (turn === null || turn?.status === "inProgress") {
          retry = true;
        } else if (turn && generation?.phase === "unknown") {
          // oxlint-disable-next-line eslint/no-await-in-loop -- Reconcile the same saved turn with the live generation.
          await this.turnEvents.handleTurn(threadId, turn);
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
      const { data } = await this.history.listTurns(threadId);
      const turn = data.find((current) => current.id === turnId || matchesClient(current, clientId));
      if (this.getGeneration(clientId) !== generation) return;
      if (turn && turn.status !== "inProgress") {
        await this.turnEvents.handleTurn(threadId, turn);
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

  private notifyAccount(method: string, params: Record<string, unknown>): boolean {
    if (method === "account/login/completed") {
      if (typeof params.loginId === "string" && params.loginId === this.loginId && typeof params.success === "boolean") {
        void this.finishLogin(params.loginId, params.success);
      }
      return true;
    }
    if (method === "account/updated" && this.state.connection === "ready" && !this.loginId) {
      void this.refreshAccount().catch(() => {
        // Keep the current account state if the background refresh fails.
      });
      return true;
    }
    return false;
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

  private registerSubmission(submission: Submission, generation: Generation, previousClientId: string | undefined) {
    this.submissions.set(submission.clientId, submission);
    const generations = previousClientId === undefined
      ? this.state.generations : omitGenerations(this.state.generations, [previousClientId]);
    if (previousClientId !== undefined) this.submissions.delete(previousClientId);
    this.update({ generations: { ...generations, [submission.clientId]: generation } });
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
