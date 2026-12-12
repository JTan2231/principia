import type { AppEventListener, AppState, ChatDeletionResult } from "#src/shared/rpc";
import type { CodexServiceOptions, Params } from "./service-types";
import { nullable, optional } from "./protocol-fields";
import { CodexConnectionError } from "./connection-error";
import { ServiceComponents } from "./service-components";
import { ServiceRecovery } from "./service-recovery";
import { deleteConfirmedChats } from "./chat-deletion-session";
import { errorMessage } from "./turn-submission";
import { inProgress } from "./chat-history";
import { isDefined } from "#src/shared/optional";

const SHUTDOWN_GRACE_MS = 500;
class CodexSession extends ServiceComponents {
  private readonly recovery: ServiceRecovery;
  private readonly mutating = new Set<string | symbol>();
  private readonly deleting = new Set<string>();
  private readonly pendingDeletions = new Set<Promise<ChatDeletionResult>>();
  private readonly startingDiscussions = new Set<{ readonly threadId: string }>();
  private attempted = false;
  private closeAttempt?: Promise<void>;
  private connectionAttempt?: Promise<AppState>;
  public constructor(options: CodexServiceOptions, emit: AppEventListener) {
    super(options, emit, (reason) => {
      this.disconnect(reason);
    });
    this.recovery = new ServiceRecovery(this, () => Boolean(this.closeAttempt));
  }
  private disconnect(error: Readonly<Error>): void {
    this.recovery.cancel();
    this.names.cancelAll();
    this.conversation.fresh.clear();
    this.history.projectThreads.clear();
    this.ashtrayApprovals.clear();
    this.account.disconnect();
    const generations = this.disconnectedGenerations();
    this.revisions.disconnect();
    this.jobReports.disconnect();
    this.conversation.update({ account: "unknown", connection: "offline", error: error.message, generations, quota: optional() });
  }
  private disconnectedGenerations(): AppState["generations"] {
    const generations = { ...this.conversation.snapshot.generations };
    for (const [clientId, submission] of this.conversation.submissions) {
      const generation = this.conversation.disconnectSubmission(submission);
      if (generation) {
        generations[clientId] = generation;
      }
    }
    return generations;
  }

  public async getState(): Promise<AppState> {
    if (this.connectionAttempt) {
      return this.connectionAttempt;
    }
    if (this.attempted) {
      return this.conversation.snapshot;
    }
    return this.reconnect();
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
    this.connectionAttempt = this.connectAttempt();
    return this.connectionAttempt;
  }

  public async stopGeneration(clientId: string): Promise<void> {
    const submission = this.conversation.submissions.get(clientId);
    if (submission && this.conversation.transition(submission, "stop", { error: nullable() })) {
      await this.interrupt(clientId);
    }
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  public close(): Promise<void> {
    this.closeAttempt ??= this.shutdown();
    return this.closeAttempt;
  }

  private async stopPendingTurns(): Promise<void> {
    const stops = [
      ...[...this.conversation.submissions.keys()].map(async (clientId) => this.stopGeneration(clientId)),
      ...this.revisions.stopPending(),
    ];
    if (stops.length > 0) {
      // oxlint-disable-next-line typescript/no-invalid-void-type -- The shutdown deadline resolves without a value.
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
  }

  private async shutdown(): Promise<void> {
    this.recovery.cancel();
    await Promise.all([this.names.close(), this.stopPendingTurns()]);
    await Promise.allSettled([
      ...this.conversation.drafts.pending.values(), ...this.revisions.pendingSaves(), ...this.pendingDeletions,
    ]);
    await this.history.finishDiscards();
    try {
      await this.transport.close();
    } finally {
      await Promise.all([
        this.options.ashtray?.close(), this.options.draftDiscussions?.close(),
        this.options.chatSpeeds?.close(), this.options.chatPermissions?.close(), this.options.chatStartingSettings?.close(),
      ]);
    }
  }

  private async connectAttempt(): Promise<AppState> {
    try {
      return await this.connect();
    } finally {
      delete this.connectionAttempt;
    }
  }
  private async connect(): Promise<AppState> {
    this.conversation.update({ connection: "connecting", error: nullable() });
    try {
      await this.transport.connect();
    } catch (error) {
      this.conversation.update({ account: "unknown", connection: "offline", error: errorMessage(error) });
      return this.conversation.snapshot;
    }
    await this.refreshAccount();
    await this.finishConnect();
    return this.conversation.snapshot;
  }
  private async refreshAccount(): Promise<void> {
    try {
      await this.account.refreshAccount();
    } catch (error) {
      this.conversation.update({ account: "unknown", error: errorMessage(error) });
    }
  }
  private async finishConnect(): Promise<void> {
    const unknown = [...this.conversation.submissions.values()].filter((submission) => submission.delivery.stage === "unknown");
    await Promise.allSettled(unknown.map(async (submission) => this.recovery.recoverUnknownTurn(submission)));
    await this.recovery.recoverPendingVideos().catch(() => {
      this.conversation.update({ error: "Principia could not check pending videos. Reconnect to try again." });
    });
    if (this.conversation.snapshot.connection === "connecting") {
      this.revisions.retryForkCleanup();
      this.conversation.update({ connection: "ready" });
      this.conversation.historyChanged();
      void this.recovery.recoverManagedImplementations();
    }
  }

  public async mutate<Result>(key: string | symbol | undefined, action: () => Promise<Result>): Promise<Result> {
    this.checkMutation(key);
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
  public async startDiscussion<Result>(threadId: string, action: () => Promise<Result>): Promise<Result> {
    this.requireReady();
    if (this.deleting.has(threadId)) {
      throw new Error("Wait for chat deletion to finish.");
    }
    const start = { threadId };
    this.startingDiscussions.add(start);
    try {
      return await action();
    } finally {
      this.startingDiscussions.delete(start);
    }
  }

  public async deleteChat(params: Params<"deleteChat">): Promise<ChatDeletionResult> {
    const pending = deleteConfirmedChats(this, params);
    this.pendingDeletions.add(pending);
    try {
      return await pending;
    } finally {
      this.pendingDeletions.delete(pending);
    }
  }

  public async deleteChats<Result>(threadIds: readonly string[], action: () => Promise<Result>): Promise<Result> {
    const ids = [...new Set(threadIds)];
    this.checkDeletion(ids);
    for (const id of ids) {
      this.deleting.add(id);
    }
    try {
      return await action();
    } finally {
      for (const id of ids) {
        this.deleting.delete(id);
      }
    }
  }

  private checkDeletion(ids: readonly string[]): void {
    this.requireReady();
    for (const id of ids) {
      this.checkMutation(id);
    }
    if ([...this.startingDiscussions].some(({ threadId }) => ids.includes(threadId))) {
      throw new Error("Wait for the draft discussion to start before deleting the chat.");
    }
  }

  private requireReady(): void {
    if (this.closeAttempt) {
      throw new CodexConnectionError("Codex is closing.");
    }
    if (this.conversation.snapshot.connection !== "ready") {
      throw new CodexConnectionError("Reconnect to Codex first.");
    }
  }

  private checkMutation(key: string | symbol | undefined): void {
    this.requireReady();
    if (
      isDefined(key) &&
      (this.mutating.has(key) ||
        (typeof key === "string" &&
          (this.deleting.has(key) ||
            inProgress(this.conversation.findGeneration(key)?.[1]) ||
            this.conversation.drafts.pending.has(key) ||
            this.revisions.inProgress(key))))
    ) {
      throw new Error("Wait for the current operation to finish.");
    }
  }
}
export { CodexSession };
