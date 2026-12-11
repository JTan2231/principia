/* oxlint-disable eslint/max-lines -- Managed CI owns the lifecycle of the attempt and its saved report. */
import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type { JobReportState, ManagedCiAction, ManagedCiSummary } from "#src/shared/managed-ci";
import { activityOrigins, recordDeletedThread, retainOwnership } from "./managed-origins";
import { activityRecordKey, readSavedSeeds } from "./managed-dashboard";
import { attemptId, attemptPaths, readAttempts, removeAttempt, saveAttempt } from "./saved-records";
import { createAttempt, createWorktree } from "./managed-worktree";
import { message, updateStatus } from "./managed-attempt";
import { performAction, pollInterval, readyToPoll } from "./managed-actions";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Implementation } from "./managed-worktree";
import { ManagedJobReports } from "./managed-job-reports";
import { ManagedJobs } from "./managed-jobs";
import type { ReportCodex } from "./managed-job-reports";
import nodePath from "node:path";
import { projectOptions } from "./telete-project";

const step = 1;
const maxConcurrentJobs = 4;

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
  private readonly directory: string;
  private readonly records = new Map<string, Attempt>();
  private readonly working = new Map<string, Promise<void>>();
  private readonly removed = new Set<string>();
  private readonly activityKeys = new Map<string, string>();
  private activitySeedRead?: Promise<ActivitySeeds>;
  private readonly loaded: Promise<void>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closing = false;
  private started = false;
  private pollCursor = 0;
  private readonly publish: (summary: DeepReadonly<ManagedCiSummary>) => void;
  private readonly runtime: ManagedCiRuntime;

  public constructor(dataDirectory: string, publish: (summary: DeepReadonly<ManagedCiSummary>) => void, runtime: ManagedCiRuntime) {
    this.publish = publish;
    this.runtime = runtime;
    this.directory = nodePath.join(dataDirectory, "managed-ci");
    this.jobs = new ManagedJobs({
      binary: runtime.binary,
      configPath: (id): string => attemptPaths(this.directory, id).config,
      isActive: (threadId): boolean => !this.closing && !this.removed.has(threadId),
      observerPath: (id): string => attemptPaths(this.directory, id).observer,
      owner: runtime.owner,
      save: async (record): Promise<void> => this.save(record),
    });
    this.jobReports = new ManagedJobReports({
      codex: runtime.reportCodex,
      evidenceFor: (input): (() => ReturnType<ManagedJobs["reportEvidence"]>) => {
        const record = this.records.get(input.clientId);
        if (record?.status.threadId !== input.threadId || record.status.job?.id !== input.jobId || this.removed.has(input.threadId)) {
          throw new Error("This CI job changed or is no longer available.");
        }
        const snapshot = { ...record };
        return async () => this.jobs.reportEvidence(snapshot);
      },
      path: (id): string => attemptPaths(this.directory, id).report,
      publish: runtime.reportChanged,
      ready: async (): Promise<void> => this.loaded,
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
    this.activitySeedRead = readSavedSeeds(records, async (record) => this.jobs.queueConfig(record, true));
    try {
      return await this.activitySeedRead;
    } finally {
      delete this.activitySeedRead;
    }
  }

  public async activityOrigins(): Promise<ActivityOrigins> {
    await this.loaded;
    return activityOrigins(this.directory, this.activityRecords(), [...this.removed]);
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

  public async begin(implementation: Implementation): Promise<{ worktree: string }> {
    await this.loaded;
    if (this.closing || this.records.has(implementation.clientId) || !attemptId.test(implementation.clientId)) {
      throw new Error("This CI attempt is no longer available.");
    }
    const { record, config } = await createAttempt(implementation);
    await this.save(record);
    return this.startImplementation(record, config);
  }

  private async startImplementation(record: Attempt, config: Readonly<Record<string, unknown>>): Promise<{ worktree: string }> {
    try {
      const binary = await this.runtime.binary();
      record.base = await createWorktree(record, { binary, config: attemptPaths(this.directory, record.status.clientId).config }, config);
      updateStatus(record, { phase: "implementing" });
      await this.save(record);
      return { worktree: record.status.worktree };
    } catch (error) {
      updateStatus(record, { error: message(error), phase: "failed" });
      await this.save(record);
      throw error;
    }
  }

  public finish(threadId: string, clientId: string, completed: boolean): void {
    this.background(clientId, async () => {
      const record = this.records.get(clientId);
      if (!record || record.status.threadId !== threadId || record.status.phase !== "implementing") {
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
    if (this.started) {
      return;
    }
    this.started = true;
    this.schedule(0);
  }

  public async close(): Promise<void> {
    this.closing = true;
    clearTimeout(this.timer);
    await this.jobReports.close();
  }

  public async remove(threadId: string): Promise<void> {
    await this.loaded;
    this.removed.add(threadId);
    await recordDeletedThread(this.directory, threadId);
    this.runtime.activityChanged();
    await Promise.allSettled([this.activitySeedRead]);
    const records = [...this.records.entries()].filter(([, record]: readonly [string, DeepReadonly<Attempt>]) => (
      record.status.threadId === threadId));
    await Promise.all(records.map(async ([id]: readonly [string, Attempt]) => {
      await Promise.resolve(this.working.get(id)).catch(() => {
        /* Ignore the previous operation failure. */
      });
      const record = this.records.get(id);
      if (record) {
        await this.retainReceipt(record);
      }
      await this.jobReports.remove(id);
      await removeAttempt(this.directory, id);
      this.records.delete(id);
      this.activityKeys.delete(id);
    }));
    this.runtime.activityChanged();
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
    await Promise.resolve(this.working.get(clientId)).catch(() => {
      /* Ignore the previous operation failure. */
    });
    const record = this.records.get(clientId);
    if (this.closing || !record || record.status.threadId !== threadId || this.removed.has(threadId) || this.working.has(clientId)) {
      throw new Error("This CI attempt is no longer available.");
    }
    const task = performAction(this.jobs, record, { action, revision });
    this.working.set(clientId, task);
    try {
      await task;
    } finally {
      this.working.delete(clientId);
    }
  }

  private async load(): Promise<void> {
    const attempts = await readAttempts(this.directory);
    await Promise.all(attempts.map(async ([id, record]: readonly [string, Attempt]) => {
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
    }));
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
      await retainOwnership(this.directory, record);
    } catch {
      // Observation reports missing legacy queue identities per submission.
    }
  }

  private async save(record: Attempt): Promise<void> {
    const { clientId, threadId } = record.status;
    if (this.removed.has(threadId)) {
      return;
    }
    await saveAttempt(this.directory, record);
    if (activityRecordKey(record) !== this.activityKeys.get(clientId)) {
      await this.retainReceipt(record);
    }
    this.records.set(clientId, record);
    if (!this.closing && !this.removed.has(threadId)) {
      this.publish(record.status);
      this.publishActivity(record);
    }
  }

  private async runWhenLoaded(run: () => Promise<void>): Promise<void> {
    await this.loaded;
    await run();
  }

  private async finishTask(id: string, task: DeepReadonly<PromiseLike<void>>): Promise<void> {
    try {
      await task;
    } catch {
      // Operation errors are saved on the attempt. Storage errors leave the prior disk record.
    } finally {
      this.working.delete(id);
    }
  }

  private background(id: string, run: () => Promise<void>): void {
    if (this.working.has(id) || this.closing) {
      return;
    }
    const task = this.runWhenLoaded(run);
    this.working.set(id, task);
    void this.finishTask(id, task);
  }

  private schedule(delay: number): void {
    if (this.closing) {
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
    if (this.closing) {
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
      this.background(record.status.clientId, async () => this.refreshRecord(record));
    }
    this.pollCursor = (this.pollCursor + count) % eligible.length;
  }
}

export { ManagedCi };
