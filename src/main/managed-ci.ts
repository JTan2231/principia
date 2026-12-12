/* oxlint-disable eslint/max-lines -- Managed CI owns the lifecycle of the attempt and its saved report. */
import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type { JobReportState, ManagedCiAction, ManagedCiSummary } from "#src/shared/managed-ci";
import { activityOrigins, retainOwnership } from "./managed-origins";
import { activityRecordKey, readSavedSeeds } from "./managed-dashboard";
import { createAttempt, createWorktree } from "./managed-worktree";
import { isDeleted, markDeleted, withLiveChat } from "./chat-lifetime";
import { message, updateStatus } from "./managed-attempt";
import { performAction, pollInterval, readyToPoll } from "./managed-actions";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Implementation } from "./managed-worktree";
import { ManagedJobReports } from "./managed-job-reports";
import { ManagedJobs } from "./managed-jobs";
import { ManagedStore } from "./managed-store";
import type { ReportCodex } from "./managed-job-reports";
import { projectOptions } from "./telete-project";

const step = 1;
const maxConcurrentJobs = 4;

const checkResults = (results: readonly Readonly<PromiseSettledResult<unknown>>[]): void => {
  const failure = results.find((result) => result.status === "rejected");
  if (failure) { throw new Error(message(failure.reason), { cause: failure.reason }); }
};

interface ManagedCiRuntime {
  readonly owner: string;
  readonly binary: () => Promise<string>;
  readonly reportCodex: () => ReportCodex;
  readonly reportChanged: (report: DeepReadonly<JobReportState>) => void;
  readonly activityChanged: () => void;
}

class ManagedCi {
  private readonly jobs: ManagedJobs;
  public readonly jobReports: ManagedJobReports;
  private readonly store: ManagedStore;
  private readonly pending = new Set<Promise<unknown>>();
  private readonly records = new Map<string, Attempt>();
  private readonly working = new Map<string, Promise<void>>();
  private readonly removed = new Set<string>();
  private readonly activityKeys = new Map<string, string>();
  private activitySeedRead?: Promise<ActivitySeeds>;
  private readonly loaded: Promise<void>;
  private readonly loadErrors: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closing = false;
  private started = false;
  private pollCursor = 0;
  private readonly publish: (summary: DeepReadonly<ManagedCiSummary>) => void;
  private readonly runtime: ManagedCiRuntime;

  public constructor(dataDirectory: string, publish: (summary: DeepReadonly<ManagedCiSummary>) => void, runtime: ManagedCiRuntime) {
    this.publish = publish;
    this.runtime = runtime;
    this.store = new ManagedStore(dataDirectory);
    this.jobs = new ManagedJobs({
      binary: runtime.binary,
      // Finish a submission already admitted before shutdown. Deletion still stops it.
      isActive: async (threadId): Promise<boolean> => this.liveThread(threadId),
      owner: runtime.owner,
      save: async (record): Promise<void> => this.save(record),
      store: this.store,
    });
    this.jobReports = new ManagedJobReports({
      available: ({ clientId, jobId, threadId }): boolean => {
        const status = this.records.get(clientId)?.status;
        return status?.threadId === threadId && status.job?.id === jobId && !this.removed.has(threadId);
      },
      codex: runtime.reportCodex,
      evidenceFor: async (record): ReturnType<ManagedJobs["reportEvidence"]> => this.jobs.reportEvidence(record),
      isActive: async (threadId): Promise<boolean> => this.isActive(threadId),
      publish: runtime.reportChanged,
      ready: async (): Promise<void> => this.loaded,
      store: this.store,
    });
    this.loaded = this.load();
  }

  public readonly options = projectOptions;

  public async list(): Promise<ManagedCiSummary[]> {
    await this.loaded;
    return [...this.records.values()].map((record: Attempt) => record.status);
  }

  public async activitySeeds(): Promise<ActivitySeeds> {
    await this.loaded;
    if (this.activitySeedRead) {
      return this.activitySeedRead;
    }
    const records = this.activityRecords().filter(({ prepared }) => prepared === true);
    if (this.closing) { return { candidates: [], errors: [] }; }
    this.activitySeedRead = readSavedSeeds(records, async ({ status }) =>
      this.store.locked(status.clientId, async (record) => {
        if (record?.prepared !== true || !await this.isActive(record.status.threadId)) {
          throw new Error("This CI attempt is no longer available.");
        }
        return this.store.queueConfig(record, true);
      }));
    try {
      return await this.activitySeedRead;
    } finally {
      delete this.activitySeedRead;
    }
  }

  public async activityOrigins(): Promise<ActivityOrigins> {
    await this.loaded;
    const origins = await activityOrigins(this.store, this.activityRecords(), [...this.removed]);
    origins.errors.push(...this.loadErrors);
    return origins;
  }

  private activityRecords(): Attempt[] {
    return [...this.records.values()].filter(({ status }) => !this.removed.has(status.threadId));
  }

  public async pendingImplementations(): Promise<{ threadId: string; clientId: string }[]> {
    await this.loaded;
    return [...this.records.values()]
      .filter((record) => record.status.phase === "implementing")
      .map(({ status: { clientId, threadId } }: DeepReadonly<Attempt>) => ({ clientId, threadId }));
  }

  private async liveThread(threadId: string): Promise<boolean> {
    return !await isDeleted(this.store.profile, threadId) && !this.removed.has(threadId);
  }

  private async isActive(threadId: string): Promise<boolean> {
    return await this.liveThread(threadId) && !this.closing;
  }

  private async track<Value>(run: () => Promise<Value>): Promise<Value> {
    if (this.closing) { throw new Error("Principia is closing."); }
    const task = run();
    this.pending.add(task);
    try {
      return await task;
    } finally {
      this.pending.delete(task);
    }
  }

  public async begin<Value>(implementation: Implementation, dispatch: (worktree: string) => Promise<Value>): Promise<Value> {
    await this.loaded;
    const { clientId, threadId } = implementation;
    return this.track(async () => this.store.locked(clientId, async (saved) => {
      if (saved || !await this.isActive(threadId)) {
        throw new Error("This CI attempt is no longer available.");
      }
      const { record, config } = await createAttempt(implementation);
      // Publish the first record before deletion can enumerate the thread's attempts.
      await withLiveChat(this.store.profile, threadId, async () => this.save(record));
      const worktree = await this.startImplementation(record, config);
      // Recovery must wait until Codex answers turn/start. Terminal notifications queue finish() behind this lock.
      if (!await this.isActive(threadId)) { throw new Error("This CI attempt is no longer available."); }
      return dispatch(worktree);
    }));
  }

  private async startImplementation(record: Attempt, config: Readonly<Record<string, unknown>>): Promise<string> {
    try {
      const binary = await this.runtime.binary();
      record.base = await createWorktree(record, binary, async () => this.store.saveConfig(record.status.clientId, config));
      updateStatus(record, { phase: "implementing" });
      await this.save(record);
      return record.status.worktree;
    } catch (error) {
      updateStatus(record, { error: message(error), phase: "failed" });
      await this.save(record);
      throw error;
    }
  }

  public finish(threadId: string, clientId: string, completed: boolean): void {
    this.background(clientId, async (record) => {
      if (record.status.threadId !== threadId || record.status.phase !== "implementing") {
        return;
      }
      if (completed) {
        await this.jobs.prepare(record);
      } else {
        updateStatus(record, { error: "The implementation did not complete. CI was not submitted.", phase: "skipped" });
        await this.save(record);
      }
    });
  }

  public start(): void {
    if (this.started || this.closing) {
      return;
    }
    this.started = true;
    this.schedule(0);
  }

  public stop(): void {
    this.started = false;
    clearTimeout(this.timer);
  }

  public async close(): Promise<void> {
    this.closing = true;
    this.stop();
    const results = await Promise.allSettled([
      this.loaded, this.jobReports.close(), this.activitySeedRead, ...this.pending, ...this.working.values(),
    ]);
    checkResults(results);
  }

  public async remove(threadId: string): Promise<void> {
    this.removed.add(threadId);
    await this.track(async () => {
      await markDeleted(this.store.profile, threadId);
      this.runtime.activityChanged();
      await Promise.allSettled([this.loaded, this.activitySeedRead]);
      // Another desktop can create an attempt after startup. Discover it from the store.
      const errors = await this.visitAttempts(async (id) => this.removeIfMatching(id, threadId));
      this.runtime.activityChanged();
      if (errors.length > 0) { throw new Error(errors.join("\n")); }
    });
  }

  private async removeIfMatching(id: string, threadId: string): Promise<void> {
    const candidate = this.records.get(id) ?? await this.store.read(id);
    if (candidate?.status.threadId !== threadId) { return; }
    // A report can be waiting for this lock to publish. Cancel it before acquiring the lock.
    await this.jobReports.remove(id);
    await this.store.locked(id, async (record) => {
      if (record?.status.threadId === threadId) {
        await retainOwnership(this.store, record);
        await this.store.remove(id);
      }
      this.records.delete(id);
      this.activityKeys.delete(id);
    });
  }

  public async action({
    threadId,
    clientId,
    action,
    revision,
  }: {
    readonly threadId: string;
    readonly clientId: string;
    readonly action: ManagedCiAction;
    readonly revision?: string;
  }): Promise<void> {
    await this.loaded;
    const expected = this.records.get(clientId)?.status;
    await this.track(async () => this.current(clientId, async (record) => {
      if (!record || record.status.threadId !== threadId ||
        (action !== "refresh" && (expected?.phase !== record.status.phase || expected.job?.id !== record.status.job?.id))) {
        throw new Error("This CI attempt is no longer available.");
      }
      await performAction(this.jobs, record, { action, revision });
    }));
  }

  private async current(id: string, run: (record?: Attempt) => Promise<void>): Promise<void> {
    await this.store.locked(id, async (record) => {
      if (!record || !await this.isActive(record.status.threadId)) {
        this.records.delete(id);
        this.activityKeys.delete(id);
        await run();
        return;
      }
      if (JSON.stringify(this.records.get(id)?.status) !== JSON.stringify(record.status)) {
        this.records.set(id, { ...record });
        this.publish(record.status);
        this.publishActivity(record);
      }
      await run(record);
    });
  }

  private async visitAttempts(visit: (id: string) => Promise<void>): Promise<string[]> {
    const ids = await this.store.ids();
    const errors: string[] = [];
    for (let offset = 0; offset < ids.length; offset += maxConcurrentJobs) {
      const batch = ids.slice(offset, offset + maxConcurrentJobs);
      // oxlint-disable-next-line eslint/no-await-in-loop -- Bound open files and SQLite connections during a profile scan.
      const results = await Promise.allSettled(batch.map(async id => visit(id)));
      for (const [index, result] of results.entries()) {
        if (result.status === "rejected") { errors.push(`CI attempt ${batch[index]}: ${message(result.reason)}`); }
      }
    }
    return errors;
  }

  private async load(): Promise<void> {
    const errors = await this.visitAttempts(async (id) => this.store.locked(id, async (record) => {
      if (!record) { return; }
      if (await isDeleted(this.store.profile, record.status.threadId)) {
        await retainOwnership(this.store, record);
        await this.store.remove(id);
        return;
      }
      await this.loadRecord(record);
    }));
    // A damaged attempt appears in Active jobs diagnostics. Other attempts can recover independently.
    this.loadErrors.push(...errors);
  }

  private async loadRecord(record: Attempt): Promise<void> {
    const { clientId: id } = record.status;
    await Promise.all([
      this.jobReports.load(record.status),
      this.retainReceipt(record),
    ]);
    if (record.status.phase === "creating") {
      updateStatus(record, { error: "Principia closed while Telete was creating the worktree.", phase: "failed" });
      await this.save(record);
    } else {
      this.records.set(id, record);
      this.activityKeys.set(id, activityRecordKey(record));
    }
  }

  private publishActivity(record: DeepReadonly<Attempt>): void {
    const key = activityRecordKey(record);
    const { clientId } = record.status;
    if (this.activityKeys.get(clientId) !== key) {
      this.activityKeys.set(clientId, key);
      this.runtime.activityChanged();
    }
  }

  private async retainReceipt(record: DeepReadonly<Attempt>): Promise<void> {
    try {
      await retainOwnership(this.store, record);
    } catch {
      // Observation reports missing legacy queue identities per submission.
    }
  }

  private async save(record: Attempt): Promise<void> {
    const { clientId, threadId } = record.status;
    await this.store.save(record);
    if (activityRecordKey(record) !== this.activityKeys.get(clientId)) {
      await this.retainReceipt(record);
    }
    this.records.set(clientId, { ...record });
    if (!this.closing && !this.removed.has(threadId)) {
      this.publish(record.status);
      this.publishActivity(record);
    }
  }

  private async runWhenLoaded(id: string, run: (record: Attempt) => Promise<void>): Promise<void> {
    await this.loaded;
    await this.current(id, async (record) => {
      if (record) { await run(record); }
    });
  }

  private async finishTask(id: string, task: DeepReadonly<PromiseLike<void>>): Promise<void> {
    try {
      await task;
    } catch (error) {
      // Storage errors leave the prior disk record. Report the failure without replacing that record.
      process.stderr.write(`Managed CI attempt ${id}: ${message(error)}\n`);
    } finally {
      this.working.delete(id);
    }
  }

  private background(id: string, run: (record: Attempt) => Promise<void>): void {
    if (this.working.has(id) || this.closing) {
      return;
    }
    const task = this.runWhenLoaded(id, run);
    this.working.set(id, task);
    void this.finishTask(id, task);
  }

  private schedule(delay: number): void {
    if (!this.started || this.closing) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.pollAgain();
    }, delay);
  }

  private async pollAgain(): Promise<void> {
    try {
      await this.poll();
    } catch {
      // Resume polling on the next interval after a transient read failure.
    } finally {
      this.schedule(pollInterval);
    }
  }

  private async refreshRecord(record: Attempt): Promise<void> {
    if (record.status.phase === "preparing") {
      return this.jobs.prepare(record);
    }
    if (record.status.phase === "readyToSubmit") {
      return this.jobs.submitOrReconcile(record, "submit");
    }
    if (record.status.phase === "awaitingReceipt") {
      return this.jobs.submitOrReconcile(record, "refresh");
    }
    return this.jobs.observe(record);
  }

  private async poll(): Promise<void> {
    await this.loaded;
    if (!this.started || this.closing) {
      return;
    }
    const now = Date.now();
    const eligible = [...this.records.values()].filter((record) => !this.working.has(record.status.clientId) && readyToPoll(record, now));
    if (eligible.length === 0) {
      return;
    }
    this.pollRecords(eligible);
  }
  private pollRecords(eligible: readonly Attempt[]): void {
    const count = Math.max(0, Math.min(eligible.length, maxConcurrentJobs - this.working.size));
    for (let offset = 0; offset < count; offset += step) {
      const record = eligible[(this.pollCursor + offset) % eligible.length];
      this.background(record.status.clientId, async (current) => {
        if (readyToPoll(current, Date.now())) { await this.refreshRecord(current); }
      });
    }
    this.pollCursor = (this.pollCursor + count) % eligible.length;
  }
}

export { ManagedCi };
