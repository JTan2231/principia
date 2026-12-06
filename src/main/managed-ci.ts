import { savedAttempt } from "./saved-records";
import type { ManagedCiAction, ManagedCiScope, ManagedCiSummary } from "#src/shared/managed-ci";
import { commitPattern, projectOptions } from "./telete-project";
import { createAttempt, createWorktree } from "./managed-worktree";
import { isMissingFile, writePrivateJson } from "./private-json";
import { message, updateStatus } from "./managed-attempt";
import { queueCommand, succeeded, terminal } from "./telete-status";
import { readFile, readdir, rm } from "node:fs/promises";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import { ManagedJobs } from "./managed-jobs";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";

const recordName = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const firstPosition = 0;
const immediate = 0;
const epoch = 0;
const maxConcurrentJobs = 4;
const pollInterval = 5000;
const settledInterval = 60_000;

const readyToPoll = (record: DeepReadonly<Attempt>, now: number): boolean => {
  const { phase, job, lastChecked = epoch } = record.status;
  if (phase === "preparing") {
    return true;
  }
  if (phase === "submitting") {
    return now - lastChecked >= pollInterval;
  }
  if (phase !== "observing" || !job) {
    return false;
  }
  const settled = terminal(job.releasePhase ?? job.phase);
  if (settled && (succeeded(job) || job.phase === "cancelled")) {
    return succeeded(job) && record.scope.cleanup && record.cleanupComplete !== true && now - lastChecked >= settledInterval;
  }
  if (settled) {
    return now - lastChecked >= settledInterval;
  }
  return now - lastChecked >= pollInterval;
};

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
  private pollCursor = firstPosition;

  private readonly publish: (summary: DeepReadonly<ManagedCiSummary>) => void;
  private readonly binary: () => Promise<string>;

  public constructor(dataDirectory: string, publish: (summary: DeepReadonly<ManagedCiSummary>) => void, binary: () => Promise<string>) {
    this.publish = publish;
    this.binary = binary;
    this.directory = nodePath.join(dataDirectory, "managed-ci");
    this.jobs = new ManagedJobs({
      binary,
      configPath: (id) => this.configPath(id),
      isActive: (threadId) => !this.closing && !this.removed.has(threadId),
      observerPath: (id) => this.observerPath(id),
      save: async (record) => this.save(record),
    });
    this.loaded = this.load();
  }

  public readonly options = projectOptions;

  public async list(): Promise<ManagedCiSummary[]> {
    await this.loaded;
    return [...this.records.values()].map(({ status }: Pick<Attempt, "status">) => status);
  }

  public async pendingImplementations(): Promise<{ threadId: string; clientId: string }[]> {
    await this.loaded;
    return [...this.records.values()]
      .filter((record) => record.status.phase === "implementing")
      .map(({ status: { clientId, threadId } }: DeepReadonly<Attempt>) => ({ clientId, threadId }));
  }

  public async begin(threadId: string, clientId: string, cwd: string, selected: Readonly<ManagedCiScope>): Promise<{ worktree: string }> {
    await this.loaded;
    if (this.closing || this.records.has(clientId) || !recordName.test(clientId)) {
      throw new Error("This CI attempt is no longer available.");
    }
    const { record, config } = await createAttempt({ clientId, cwd, scope: selected, threadId });
    await this.save(record);
    try {
      const binary = await this.binary();
      record.base = await createWorktree(record, { binary, config: this.configPath(clientId) }, config);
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
    this.schedule(immediate);
  }

  public close(): void {
    this.closing = true;
    clearTimeout(this.timer);
  }

  public async remove(threadId: string): Promise<void> {
    await this.loaded;
    this.removed.add(threadId);
    await Promise.all(
      [...this.records.entries()].map(async ([id, record]) => {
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

  public async action(threadId: string, clientId: string, action: ManagedCiAction, revision?: string): Promise<void> {
    await this.loaded;
    await Promise.resolve(this.working.get(clientId)).catch(() => {
      /* Ignore the previous operation failure. */
    });
    const record = this.records.get(clientId);
    if (this.closing || !record || record.status.threadId !== threadId || this.removed.has(threadId) || this.working.has(clientId)) {
      throw new Error("This CI attempt is no longer available.");
    }
    const task = this.performAction(record, action, revision);
    this.working.set(clientId, task);
    try {
      await task;
    } finally {
      this.working.delete(clientId);
    }
  }

  private async performAction(record: Attempt, action: ManagedCiAction, revision?: string): Promise<void> {
    if (action === "submit" && record.status.actions.includes(action)) {
      await (record.preparationFailed === true ? this.jobs.prepare(record) : this.jobs.submitOrReconcile(record, true));
      return;
    }
    if (record.status.phase === "submitting" && action === "refresh") {
      await this.jobs.submitOrReconcile(record, false);
      return;
    }
    if (record.status.phase !== "observing") {
      throw new Error("This CI job is not available for that action.");
    }
    await this.jobs.observe(record);
    const { job, unavailable } = record.status;
    if (action === "refresh") {
      return;
    }
    if (!job || unavailable === true || !job.actions.includes(action)) {
      throw new Error("Telete no longer offers that action.");
    }
    const queue = await this.jobs.queue(record, true);
    const target = action === "repair" || action === "recover" ? (job.responsibleJob ?? job.id) : job.id;
    const args = [action, target];
    if (action === "repair") {
      if (!isDefined(revision) || !commitPattern.test(revision)) {
        throw new Error("Enter the full commit ID of the committed repair.");
      }
      args.push(revision);
    }
    try {
      const { error } = await queueCommand(queue, args, true);
      if (error) {
        throw error;
      }
    } finally {
      await this.jobs.observe(record);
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
        if (!savedAttempt(record)) {throw new Error("The saved managed CI attempt has an invalid format.");}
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

  private background(id: string, run: () => Promise<void>): void {
    if (this.working.has(id) || this.closing) {
      return;
    }
    const task = this.loaded.then(run);
    this.working.set(id, task);
    void task
      .catch(() => {
        // Operation errors are saved on the attempt. A storage error leaves the prior disk record intact.
      })
      .finally(() => {
        this.working.delete(id);
      });
  }

  private schedule(delay: number): void {
    if (this.closing) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.poll()
        .catch(() => null)
        .finally(() => {
          this.schedule(pollInterval);
        });
    }, delay);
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
    const count = Math.min(eligible.length, maxConcurrentJobs - this.working.size);
    for (let offset = 0; offset < count; offset++) {
      const record = eligible[(this.pollCursor + offset) % eligible.length];
      this.background(record.status.clientId, async () => {
        if (record.status.phase === "preparing") {
          return this.jobs.prepare(record);
        }
        if (record.status.phase === "submitting") {
          return this.jobs.submitOrReconcile(record, record.submissionStarted !== true);
        }
        return this.jobs.observe(record);
      });
    }
    this.pollCursor = (this.pollCursor + count) % eligible.length;
  }
}

export { ManagedCi };
