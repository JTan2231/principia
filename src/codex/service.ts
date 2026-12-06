import { ConversationState } from "./conversation-state";
import type { GenerationEntry } from "./conversation-state";
import { CodexAccount } from "./account";
import type { Message } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type {
  AppBridge,
  AppEventListener,
  AppState,
  AshtrayChat,
  ChatPage,
  ChatSummary,
  Generation,
  ModelOption,
  Page,
  ProjectFolder,
} from "#src/shared/rpc";
import { ChatHistory, inProgress } from "./chat-history";
import { CodexProjects, resolveDirectory, verifyProjectCwd } from "./projects";
import type { CodexServiceOptions, Params } from "./service-types";
import { CodexTransport } from "./transport";
import { TurnSubmission, errorMessage } from "./turn-submission";
import { completeAshtrayDraft, finalDraftText } from "./ashtray";
import { AshtrayRevisions } from "./ashtray-revisions";
import { CodexConnectionError } from "./connection-error";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { TurnEvents } from "./turn-events";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { matchesClient } from "./transcript";
import { settleActivity } from "./activity";

const SHUTDOWN_GRACE_MS = 500;
const RECOVERY_RETRY_MS = 15_000;
const ACCOUNT_OPERATION = Symbol("account operation");
const PROJECT_OPERATION = Symbol("project operation");

class CodexService implements Omit<
  AppBridge,
  | "subscribe"
  | "addProjectFolder"
  | "openChatLink"
  | "getNewChatDefaults"
  | "setNewChatDefaults"
  | "getAshtrayGuidelines"
  | "setAshtrayGuidelines"
  | "getManagedCiOptions"
  | "listManagedCi"
  | "managedCiAction"
> {
  private readonly options: CodexServiceOptions;


  private readonly transport: CodexTransport;
  private readonly projects: CodexProjects;
  private readonly history: ChatHistory;
  private readonly turnEvents: TurnEvents;
  private readonly turnSubmission: TurnSubmission;

  private readonly draftSaves = new Map<string, Promise<AshtrayChat>>();
  private readonly revisions: AshtrayRevisions;

  private readonly mutating = new Set<string | symbol>();

  private connectionAttempt: Promise<AppState> | null = null;
  private closeAttempt: Promise<void> | null = null;
  private managedRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly account: CodexAccount;
  private attempted = false;

  private readonly conversation: ConversationState;

  public constructor(options: CodexServiceOptions, emit: AppEventListener) {
    this.options = options;
    this.conversation = new ConversationState(emit);

    this.transport = new CodexTransport(
      options,
      (message) => {
        this.turnEvents.receive(message);
      },
      (error) => {
        this.disconnect(error);
      },
    );
    this.account = new CodexAccount({
      openSignInUrl: options.openSignInUrl,
      state: (): AppState => this.conversation.snapshot,
      transport: this.transport,
      update: (change): void => { this.conversation.update(change); },
    });
    this.projects = new CodexProjects(this.transport);
    this.history = new ChatHistory({
      conversation: this.conversation,
      clearRevision: (threadId): void => {
        this.revisions.clear(threadId);
      },
      completeDraft:  async (threadId, attempt, output): Promise<AshtrayChat> => this.completeDraft(threadId, attempt, output),
      draftSaves: this.draftSaves,
      projects: this.projects,
      settings: options,
      transport: this.transport,
    });
    this.revisions = new AshtrayRevisions({
      ashtray: options.ashtray,
      checkCwd:  async (source): Promise<string> => this.checkRevisionCwd(source),
      findTurn:  async (threadId, clientId): Promise<Turn | undefined> => this.history.findClientTurn(threadId, clientId),
      promote: (threadId, ashtray): void => {
        const generation = this.conversation.findGeneration(threadId);
        if (generation) {
          this.conversation.patchGeneration(generation[0], { ashtray });
        }
        this.conversation.historyChanged(threadId);
      },
      publish: (ashtrayRevisions): void => {
        this.conversation.update({ ashtrayRevisions });
      },
      readAshtrayGuidelines: options.readAshtrayGuidelines,
      transport: this.transport,
    });
    this.turnEvents = new TurnEvents({
      conversation: this.conversation,
      completeDraft:  async (threadId, attempt, output): Promise<AshtrayChat> => this.completeDraft(threadId, attempt, output),
      emit: (event): void => {
        emit(event);
      },
      finishImplementation: (threadId, clientId, completed): void =>
        options.managedCi?.finish(threadId, clientId, completed),
      interrupt:  async (clientId): Promise<void> => this.interrupt(clientId),
      interruptDelegate:  async (threadId, turnId): Promise<void> => this.interruptDelegate(threadId, turnId),
      notifyAccount: (method, params): boolean => this.account.notifyAccount(method, params),
      revisions: this.revisions,
    });
    this.turnSubmission = new TurnSubmission({
      conversation: this.conversation,
      completeDraft:  async (threadId, attempt, output): Promise<AshtrayChat> => this.completeDraft(threadId, attempt, output),
      draftSaves: this.draftSaves,
      handleTurn:  async (threadId, turn): Promise<void> => this.turnEvents.handleTurn(threadId, turn),
      history: this.history,
      projects: this.projects,
      settings: options,
      transport: this.transport,
    });
  }

  private disconnect(error: Readonly<CodexConnectionError>): void {
    clearTimeout(this.managedRecoveryTimer);
    this.conversation.fresh.clear();
    this.account.disconnect();
    const generations = { ...this.conversation.snapshot.generations };
    for (const [clientId, submission] of this.conversation.submissions) {
      submission.approvalItems?.clear();
      submission.approvals?.clear();
      submission.delegatedTurns.clear();
      const generation = this.conversation.getGeneration(clientId);
      if (generation && inProgress(generation) && generation.phase !== "saving") {
        generations[clientId] = {
          ...generation,
          approvals: undefined,
          error: "Delivery is uncertain. Reconnect to check saved history.",
          messages: generation.messages.map((message: DeepReadonly<Message>) => settleActivity(message, "interrupted")),
          phase: "unknown",
        };
      }
    }
    this.revisions.disconnect();
    this.conversation.update({
      account: "unknown",
      connection: "offline",
      error: error.message,
      generations,
    });
  }

  public async getState(): Promise<AppState> {
    return this.connectionAttempt ?? (this.attempted ? this.conversation.snapshot : this.reconnect());
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  public reconnect(): Promise<AppState> {
    if (this.connectionAttempt) {
      return this.connectionAttempt;
    }
    if (this.conversation.snapshot.connection === "ready") {
      return Promise.resolve(this.conversation.snapshot);
    }
    this.attempted = true;
    this.connectionAttempt = this.connect().finally(() => {
      this.connectionAttempt = null;
    });
    return this.connectionAttempt;
  }

  public async login(): Promise<void> {
    await this.mutate(ACCOUNT_OPERATION, async () => this.account.login());
  }

  public async cancelLogin(): Promise<void> {
    await this.mutate(ACCOUNT_OPERATION, async () => this.account.cancelPendingLogin());
  }

  public async logout(): Promise<AppState> {
    return this.mutate(ACCOUNT_OPERATION, async () => this.account.logout());
  }

  public async listModels(): Promise<ModelOption[]> {
    return this.account.listModels();
  }

  public  async listProjects(): Promise<ProjectFolder[]> {
    return this.projects.listProjects();
  }

  public  async addProjectFolder(path: string): Promise<ProjectFolder> {
    return this.mutate(PROJECT_OPERATION,  async () => this.projects.addProjectFolder(path));
  }

  public  async listChats(params: Params<"listChats">): Promise<Page<ChatSummary>> {
    return this.history.listChats(params);
  }

  public  async readChat(params: Params<"readChat">): Promise<ChatPage> {
    return this.history.readChat(params);
  }

  public  async send(params: Params<"send">): Promise<{ threadId: string }> {
    return this.mutate(params.threadId,  async () => this.turnSubmission.sendMessage(params));
  }

  public async managedCiProjectPath(projectId: string): Promise<string> {
    const folder = await this.projects.requireFolder(projectId);
    return folder.path;
  }

  public  async approveAshtrayDraft(params: Params<"approveAshtrayDraft">): Promise<{ threadId: string }> {
    return this.mutate(params.threadId, async () => {
      const result = await this.turnSubmission.approveAshtrayDraft(params);
      this.revisions.retainActivity(params.threadId);
      return result;
    });
  }

  public async reviseAshtrayDraft(params: Params<"reviseAshtrayDraft">): Promise<void> {
    await this.mutate(params.threadId, async () => {
      if (this.conversation.snapshot.account !== "signedIn") {
        throw new Error("Sign in before revising the draft.");
      }
      await this.revisions.start(params);
    });
  }

  public  async stopAshtrayRevision({ threadId }: Params<"stopAshtrayRevision">): Promise<void> {
    return this.revisions.stop(threadId);
  }

  public  async retryAshtrayRevisionSave({ threadId }: Params<"retryAshtrayRevisionSave">): Promise<void> {
    return this.mutate(threadId,  async () => this.revisions.retrySave(threadId));
  }

  private async checkRevisionCwd(source: Thread): Promise<string> {
    const folder = hasText(source.projectId) ? await this.projects.requireFolder(source.projectId) : undefined;
    const cwd = await resolveDirectory(source.cwd);
    if (folder) {
      verifyProjectCwd(cwd, folder);
    }
    return cwd;
  }

  public  async respondToApproval(params: Params<"respondToApproval">): Promise<void> {
    return this.turnEvents.respondToApproval(params);
  }

  public async stop({ threadId }: Params<"stop">): Promise<void> {
    const current = this.conversation.findGeneration(threadId);
    if (current) {
      await this.stopGeneration(current[0]);
    }
  }

  private async stopGeneration(clientId: string): Promise<void> {
    const generation = this.conversation.getGeneration(clientId);
    if (!generation || !inProgress(generation) || generation.phase === "saving") {
      return;
    }
    this.conversation.patchGeneration(clientId, { error: null, phase: "stopping" });
    await this.interrupt(clientId);
  }

  public async retryAshtraySave({ threadId }: Params<"retryAshtraySave">): Promise<void> {
    await this.mutate(threadId, async () => {
      const ashtray = await this.options.ashtray?.read(threadId);
      if (!hasText(ashtray?.clientId) || ashtray.canRetrySave !== true) {
        throw new Error("This chat has no Ashtray save to retry.");
      }
      const turn = await this.history.completedDraftTurn(threadId, ashtray.clientId);
      if (!turn) {
        throw new Error("Could not find the completed Ashtray response.");
      }
      const result = await this.completeDraft(threadId, ashtray, finalDraftText(turn.items), true);
      const current = this.conversation.findGeneration(threadId);
      if (current) {
        this.conversation.patchGeneration(current[0], { ashtray: result });
      }
      this.conversation.historyChanged(threadId);
    });
  }

  public  async renameChat(params: Params<"renameChat">): Promise<void> {
    return this.mutate(params.threadId,  async () => this.history.renameChat(params));
  }

  public  async archiveChat({ threadId }: Params<"archiveChat">): Promise<void> {
    return this.mutate(threadId,  async () => this.history.removeOrRestore("thread/archive", threadId));
  }

  public  async restoreChat({ threadId }: Params<"restoreChat">): Promise<void> {
    return this.mutate(threadId,  async () => this.history.removeOrRestore("thread/unarchive", threadId));
  }

  public  async deleteChat({ threadId }: Params<"deleteChat">): Promise<void> {
    return this.mutate(threadId,  async () => this.history.removeOrRestore("thread/delete", threadId));
  }

  public  async branchChat(params: Params<"branchChat">): Promise<{ threadId: string }> {
    return this.mutate(params.threadId,  async () => this.history.branchChat(params));
  }

  public  async revertChat(params: Params<"revertChat">): Promise<void> {
    return this.mutate(params.threadId,  async () => this.history.revertChat(params));
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  public close(): Promise<void> {
    this.closeAttempt ??= this.shutdown();
    return this.closeAttempt;
  }

  private async shutdown(): Promise<void> {
    clearTimeout(this.managedRecoveryTimer);
    const stops = [
      ...[...this.conversation.submissions.keys()].map( async (clientId) => this.stopGeneration(clientId)),
      ...this.revisions.stopPending(),
    ];
    if (stops.length > 0) {
      const deadline = Promise.withResolvers<void>();
      const timer = setTimeout(deadline.resolve, SHUTDOWN_GRACE_MS);
      try {
        await Promise.race([Promise.allSettled(stops), deadline.promise]);
      } catch {
        // Closing the transport still ends the local session.
      } finally {
        clearTimeout(timer);
      }
    }
    await Promise.all([...this.draftSaves.values(), ...this.revisions.pendingSaves()]);
    await this.transport.close();
  }

  private async connect(): Promise<AppState> {
    this.conversation.update({ connection: "connecting", error: null });
    try {
      await this.transport.connect();
    } catch (error) {
      this.conversation.update({ account: "unknown", connection: "offline", error: errorMessage(error) });
      return this.conversation.snapshot;
    }
    try {
      await this.account.refreshAccount();
    } catch (error) {
      this.conversation.update({ account: "unknown", error: errorMessage(error) });
    }
    const unknown = Object.entries(this.conversation.snapshot.generations).filter(([, generation]: GenerationEntry) => generation.phase === "unknown");
    await Promise.all(unknown.map( async ([clientId, generation]: GenerationEntry) => this.recoverUnknownTurn(clientId, generation)));
    if (this.conversation.snapshot.connection === "connecting") {
      this.conversation.update({ connection: "ready" });
      this.conversation.historyChanged();
      void this.recoverManagedImplementations();
    }
    return this.conversation.snapshot;
  }

  private async recoverManagedImplementations(): Promise<void> {
    const ci = this.options.managedCi;
    if (!ci || this.closeAttempt || this.conversation.snapshot.connection !== "ready") {
      return;
    }
    let retry = false;
    try {
      const pending = await ci.pendingImplementations();
      for (const { threadId, clientId } of pending) {
        const generation = this.conversation.getGeneration(clientId);
        if (this.conversation.submissions.has(clientId) && generation?.phase !== "unknown") {
          continue;
        }
        const turn = await this.history.findClientTurn(threadId, clientId).catch(() => null);
        if (turn === null || turn?.status === "inProgress") {
          retry = true;
        } else if (turn && generation?.phase === "unknown") {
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
      this.managedRecoveryTimer = setTimeout(() => {
        void this.recoverManagedImplementations();
      }, RECOVERY_RETRY_MS);
    }
  }

  private async recoverUnknownTurn(clientId: string, generation: DeepReadonly<Generation>): Promise<void> {
    if (!hasText(generation.threadId)) {
      return;
    }
    const { threadId, turnId } = generation;
    try {
      const { data } = await this.history.listTurns(threadId);
      const turn = data.find((current) => current.id === turnId || matchesClient(current, clientId));
      if (this.conversation.getGeneration(clientId) !== generation) {
        return;
      }
      if (turn && turn.status !== "inProgress") {
        await this.turnEvents.handleTurn(threadId, turn);
      } else if (!turn && generation.ashtray?.draft) {
        this.conversation.submissions.delete(clientId);
        this.options.managedCi?.finish(threadId, clientId, false);
        this.conversation.patchGeneration(clientId, {
          error: "No implementation turn was found in this chat. Check the log before approving again.",
          phase: "failed",
        });
      }
    } catch {
      // An unmaterialized thread can disappear after a process exits.
      // Keep the uncertain result visible until the user chooses what to send next.
    }
  }

  private async mutate<Result>(key: string | symbol | undefined, action: () => Promise<Result>): Promise<Result> {
    if (this.closeAttempt) {
      throw new CodexConnectionError("Codex is closing.");
    }
    if (this.conversation.snapshot.connection !== "ready") {
      throw new CodexConnectionError("Reconnect to Codex first.");
    }
    if (
      isDefined(key) &&
      (this.mutating.has(key) ||
        (typeof key === "string" &&
          (inProgress(this.conversation.findGeneration(key)?.[1]) || this.draftSaves.has(key) || this.revisions.inProgress(key))))
    ) {
      throw new Error("Wait for the current operation to finish.");
    }
    if (isDefined(key)) {
      this.mutating.add(key);
    }
    try {
      return await action();
    } finally {
      if (isDefined(key)) {
        this.mutating.delete(key);
      }
    }
  }

  private async interrupt(clientId: string): Promise<void> {
    const generation = this.conversation.getGeneration(clientId);
    const submission = this.conversation.submissions.get(clientId);
    if (!hasText(generation?.threadId) || !hasText(generation.turnId) || !submission || submission.interruptSent) {
      return;
    }
    submission.interruptSent = true;
    try {
      await Promise.all([
        this.transport.request("turn/interrupt", { threadId: generation.threadId, turnId: generation.turnId }),
        ...[...submission.delegatedTurns].map( async ([threadId, turnId]: readonly [string, string]) => this.interruptDelegate(threadId, turnId)),
      ]);
    } catch (error) {
      if (this.conversation.submissions.get(clientId) === submission && this.conversation.getGeneration(clientId)?.phase === "stopping") {
        submission.interruptSent = false;
        this.conversation.patchGeneration(clientId, { error: errorMessage(error), phase: "running" });
      }
      throw error;
    }
  }

  private async interruptDelegate(threadId: string, turnId: string): Promise<void> {
    await this.transport.request("turn/interrupt", { threadId, turnId }).catch(() => {
      // Delegated turns can finish while the interrupt is in flight.
    });
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  private completeDraft(
    threadId: string,
    attempt: DeepReadonly<AshtrayChat>,
    output: string | undefined,
    retry = false,
  ): Promise<AshtrayChat> {
    const pending = this.draftSaves.get(threadId);
    if (pending) {
      return pending;
    }
    const storage = this.options.ashtray;
    if (!storage) {
      return Promise.reject(new Error("Ashtray drafting is unavailable."));
    }
    const save = completeAshtrayDraft(storage, threadId, attempt, output, retry).finally(() => {
      this.draftSaves.delete(threadId);
    });
    this.draftSaves.set(threadId, save);
    return save;
  }


}

export { CodexService };
