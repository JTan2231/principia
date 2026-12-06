import type { ManagedCiAction, ManagedCiSummary } from "#src/shared/managed-ci";
import { createAttempt, createWorktree } from "./managed-worktree";
import { isMissingFile, writePrivateJson } from "./private-json";
import { message, updateStatus } from "./managed-attempt";
import { performAction, pollInterval, readyToPoll } from "./managed-actions";
import { readFile, readdir, rm } from "node:fs/promises";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Implementation } from "./managed-worktree";
import { ManagedJobs } from "./managed-jobs";
import type { ProjectFolder } from "#src/shared/rpc";
import type { TeleteDashboardQueue } from "#src/shared/telete-dashboard";
import nodePath from "node:path";
import { projectOptions } from "./telete-project";
import { readManagedDashboard } from "./managed-dashboard";
import { savedAttempt } from "./saved-records";

const recordName = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const step = 1;
const maxConcurrentJobs = 4;

class ManagedCi {
  private readonly jobs: ManagedJobs;
  private readonly directory: string;
  private readonly records = new Map<string, Attempt>();
  private readonly working = new Map<string, Promise<void>>();
  private readonly removed = new Set<string>();
  private readonly loaded: Promise<void>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closing = false;
  private started = false;
  private pollCursor = 0;
  private readonly publish: (summary: DeepReadonly<ManagedCiSummary>) => void;
  private readonly binary: () => Promise<string>;

  public constructor(dataDirectory: string, publish: (summary: DeepReadonly<ManagedCiSummary>) => void, binary: () => Promise<string>) {
    this.publish = publish;
    this.binary = binary;
    this.directory = nodePath.join(dataDirectory, "managed-ci");
    this.jobs = new ManagedJobs({
      binary,
      configPath: (id): string => this.configPath(id),
      isActive: (threadId): boolean => !this.closing && !this.removed.has(threadId),
      observerPath: (id): string => this.observerPath(id),
      save: async (record): Promise<void> => this.save(record),
    });
    this.loaded = this.load();
  }

  public readonly options = projectOptions;

  public async list(): Promise<ManagedCiSummary[]> {
    await this.loaded;
    return [...this.records.values()].map((record: Attempt) => record.status);
  }

  public async dashboard(projects?: readonly DeepReadonly<ProjectFolder>[]): Promise<TeleteDashboardQueue[]> {
    await this.loaded;
    return readManagedDashboard(projects, [...this.records.values()], {
      binary: this.binary,
      hasChat: (threadId) => !this.removed.has(threadId),
      open: async (record, observerConfig) => this.jobs.queue(record, true, observerConfig),
    });
  }

  public async pendingImplementations(): Promise<{ threadId: string; clientId: string }[]> {
    await this.loaded;
    return [...this.records.values()]
      .filter((record) => record.status.phase === "implementing")
      .map(({ status: { clientId, threadId } }: DeepReadonly<Attempt>) => ({ clientId, threadId }));
  }

  public async begin(implementation: Implementation): Promise<{ worktree: string }> {
    await this.loaded;
    if (this.closing || this.records.has(implementation.clientId) || !recordName.test(implementation.clientId)) {
      throw new Error("This CI attempt is no longer available.");
    }
    const { record, config } = await createAttempt(implementation);
    await this.save(record);
    return this.startImplementation(record, config);
  }

  private async startImplementation(record: Attempt, config: Readonly<Record<string, unknown>>): Promise<{ worktree: string }> {
    try {
      const binary = await this.binary();
      record.base = await createWorktree(record, { binary, config: this.configPath(record.status.clientId) }, config);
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

  public close(): void {
    this.closing = true;
    clearTimeout(this.timer);
  }

  public async remove(threadId: string): Promise<void> {
    await this.loaded;
    this.removed.add(threadId);
    await Promise.all(
      [...this.records.entries()].map(async ([id, record]: readonly [string, Attempt]) => {
        if (record.status.threadId !== threadId) {
          return;
        }
        await Promise.resolve(this.working.get(id)).catch(() => {
          /* Ignore the previous operation failure. */
        });
        await Promise.all([
          rm(this.recordPath(id), { force: true }),
          rm(this.configPath(id), { force: true }),
          rm(this.observerPath(id), { force: true }),
        ]);
        this.records.delete(id);
      }),
    );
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

  private configPath(id: string): string {
    return nodePath.join(this.directory, `${id}.config.json`);
  }

  private observerPath(id: string): string {
    return nodePath.join(this.directory, `${id}.observer.json`);
  }

  private recordPath(id: string): string {
    return nodePath.join(this.directory, `${id}.json`);
  }

  private async load(): Promise<void> {
    const files = await readdir(this.directory).catch((error: unknown) => {
      if (!isMissingFile(error)) {
        throw error;
      }
      return [];
    });
    await Promise.all(
      files.map(async (file) => {
        const id = nodePath.basename(file, ".json");
        if (!file.endsWith(".json") || !recordName.test(id)) {
          return;
        }
        const record: unknown = JSON.parse(await readFile(this.recordPath(id), "utf8"));
        if (!savedAttempt(record)) {
          throw new Error("The saved managed CI attempt has an invalid format.");
        }
        if (record.status.phase === "creating") {
          updateStatus(record, { error: "Principia closed while Telete was creating the worktree.", phase: "failed" });
          await this.save(record);
        } else {
          this.records.set(id, record);
        }
      }),
    );
  }

  private async save(record: Attempt): Promise<void> {
    const { clientId, threadId } = record.status;
    if (this.removed.has(threadId)) {
      return;
    }
    await writePrivateJson(this.recordPath(clientId), record);
    this.records.set(clientId, record);
    if (!this.closing && !this.removed.has(threadId)) {
      this.publish(record.status);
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
    if (record.status.phase === "submitting") {
      return this.jobs.submitOrReconcile(record, record.submissionStarted !== true);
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
