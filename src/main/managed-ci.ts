import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ManagedCiAction, ManagedCiScope, ManagedCiSummary } from "../shared/managed-ci";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";
import { commitPattern, commonDirectory, git, gitValue, prepareConfig, projectOptions, readConfig, selectedScope } from "./telete-project";
import type { ProjectScope } from "./telete-project";
import { commandError, runCommand } from "./telete-runtime";
import { jobByReference, jobStatus, linkedRetry, queueCommand, snapshot, succeeded, terminal } from "./telete-status";
import type { TeleteQueue } from "./telete-status";

const recordName = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const pollInterval = 5000;
const settledInterval = 60_000;

type Attempt = {
  status: ManagedCiSummary;
  scope: ProjectScope;
  common: string;
  primary: string;
  base?: string;
  prepared?: boolean;
  env?: Record<string, string>;
  submissionStarted?: boolean;
  preparationFailed?: boolean;
  cleanupComplete?: boolean;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Managed CI could not complete the operation.";
}

async function cleanHead(worktree: string): Promise<string> {
  if (await gitValue(worktree, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none")) {
    throw new Error("The implementation worktree has uncommitted changes. Commit them before submitting CI.");
  }
  const commit = await gitValue(worktree, "rev-parse", "--verify", "HEAD^{commit}");
  if (!commitPattern.test(commit)) throw new Error("The implementation worktree has no valid commit.");
  return commit;
}

export class ManagedCi {
  private readonly directory: string;
  private readonly records = new Map<string, Attempt>();
  private readonly working = new Map<string, Promise<void>>();
  private readonly removed = new Set<string>();
  private readonly loaded: Promise<void>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closing = false;
  private started = false;
  private pollCursor = 0;

  constructor(dataDirectory: string, private readonly publish: (summary: ManagedCiSummary) => void,
    private readonly binary: () => Promise<string>) {
    this.directory = join(dataDirectory, "managed-ci");
    this.loaded = this.load();
  }

  options = projectOptions;

  async list(): Promise<ManagedCiSummary[]> {
    await this.loaded;
    return [...this.records.values()].map(record => record.status);
  }

  async pendingImplementations() {
    await this.loaded;
    return [...this.records.values()].flatMap(({ status: { phase, threadId, clientId } }) =>
      phase === "implementing" ? [{ threadId, clientId }] : []);
  }

  async begin(threadId: string, clientId: string, cwd: string, selected: ManagedCiScope) {
    await this.loaded;
    if (this.closing || this.records.has(clientId) || !recordName.test(clientId)) throw new Error("This CI attempt is no longer available.");
    const scope = await selectedScope(cwd, selected);
    const common = await commonDirectory(scope.repository);
    const config = await readConfig(scope.config, common);
    const registrations = await gitValue(scope.repository, "worktree", "list", "--porcelain", "-z");
    const first = registrations.split("\0", 1)[0];
    const primary = first.startsWith("worktree ") ? first.slice(9) : scope.repository;
    const worktree = join(scope.worktreeParent, `principia-${clientId}`);
    const record: Attempt = { scope, common, primary, status: {
      threadId, clientId, phase: "creating", repository: scope.repository, config: scope.config,
      scope: scope.label, endpoint: scope.endpoint, worktree, created: Date.now(), actions: [],
    } };
    await this.save(record);
    try {
      const binary = await this.binary();
      if (scope.preflight) {
        const result = await runCommand(scope.preflight, [scope.id, scope.config, scope.worktreeParent], { cwd: scope.repository, timeout: 30_000 });
        if (result.error) throw commandError(result, "The CI preflight command failed or timed out.");
      }
      await writePrivateJson(this.configPath(clientId), config);
      const { value } = await queueCommand({ binary, config: this.configPath(clientId) }, ["worktree", worktree], true);
      if (typeof value.commit !== "string" || !commitPattern.test(value.commit) || await commonDirectory(worktree) !== common) {
        throw new Error("Telete could not create the implementation checkout.");
      }
      record.base = value.commit;
      record.status = { ...record.status, phase: "implementing" };
      await this.save(record);
      return { worktree };
    } catch (error) {
      record.status = { ...record.status, phase: "failed", error: message(error) };
      await this.save(record);
      throw error;
    }
  }

  finish(threadId: string, clientId: string, completed: boolean) {
    this.background(clientId, async () => {
      const record = this.records.get(clientId);
      if (record?.status.threadId !== threadId || record.status.phase !== "implementing") return;
      if (completed) {
        await this.prepare(record);
      } else {
        record.status = { ...record.status, phase: "skipped", error: "The implementation did not complete. CI was not submitted." };
        await this.save(record);
      }
    });
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.schedule(0);
  }

  close() {
    this.closing = true;
    clearTimeout(this.timer);
  }

  async remove(threadId: string) {
    await this.loaded;
    this.removed.add(threadId);
    await Promise.all([...this.records.entries()].map(async ([id, record]) => {
      if (record.status.threadId !== threadId) return;
      await this.working.get(id)?.catch(() => null);
      await Promise.all([
        rm(this.recordPath(id), { force: true }), rm(this.configPath(id), { force: true }), rm(this.observerPath(id), { force: true }),
      ]);
      this.records.delete(id);
    }));
  }

  async action(threadId: string, clientId: string, action: ManagedCiAction, revision?: string) {
    await this.loaded;
    await this.working.get(clientId)?.catch(() => null);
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

  private async performAction(record: Attempt, action: ManagedCiAction, revision?: string) {
    if (action === "submit" && record.status.actions.includes(action)) {
      await (record.preparationFailed === true ? this.prepare(record) : this.submitOrReconcile(record, true));
      return;
    }
    if (record.status.phase === "submitting" && action === "refresh") {
      await this.submitOrReconcile(record, false);
      return;
    }
    if (record.status.phase !== "observing") throw new Error("This CI job is not available for that action.");
    await this.observe(record);
    const { job, unavailable } = record.status;
    if (action === "refresh") return;
    if (!job || unavailable === true || !job.actions.includes(action)) throw new Error("Telete no longer offers that action.");
    const queue = await this.queue(record, true);
    const target = action === "repair" || action === "recover" ? job.responsibleJob ?? job.id : job.id;
    const args = [action, target];
    if (action === "repair") {
      if (!revision || !commitPattern.test(revision)) throw new Error("Enter the full commit ID of the committed repair.");
      args.push(revision);
    }
    try {
      const { error } = await queueCommand(queue, args, true);
      if (error) throw error;
    } finally {
      await this.observe(record);
    }
  }

  private configPath(id: string) {
    return join(this.directory, `${id}.config.json`);
  }

  private observerPath(id: string) {
    return join(this.directory, `${id}.observer.json`);
  }

  private recordPath(id: string) {
    return join(this.directory, `${id}.json`);
  }

  private async load() {
    const files = await readdir(this.directory).catch((error: unknown) => {
      if (!isMissingFile(error)) throw error;
      return [];
    });
    await Promise.all(files.map(async file => {
      const id = file.slice(0, -5);
      if (!file.endsWith(".json") || !recordName.test(id)) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only save() creates these private records.
      const record = JSON.parse(await readFile(this.recordPath(id), "utf8")) as Attempt;
      if (record.status.phase === "creating") {
        record.status = { ...record.status, phase: "failed", error: "Principia closed while Telete was creating the worktree." };
        await this.save(record);
      } else {
        this.records.set(id, record);
      }
    }));
  }

  private async save(record: Attempt) {
    const { clientId, threadId } = record.status;
    if (this.removed.has(threadId)) return;
    await writePrivateJson(this.recordPath(clientId), record);
    this.records.set(clientId, record);
    if (!this.closing && !this.removed.has(threadId)) this.publish(record.status);
  }

  private background(id: string, run: () => Promise<void>) {
    if (this.working.has(id) || this.closing) return;
    const task = this.loaded.then(run);
    this.working.set(id, task);
    void task.catch(() => {
      // Operation errors are saved on the attempt. A storage error leaves the prior disk record intact.
    }).finally(() => { this.working.delete(id); });
  }

  private async queue(record: Attempt, observer = false): Promise<TeleteQueue> {
    const id = record.status.clientId;
    const original = this.configPath(id);
    const binary = await this.binary();
    try {
      await readConfig(original, record.common);
      return { binary, config: original, env: record.env };
    } catch (error) {
      if (!observer || await commonDirectory(record.primary) !== record.common) throw error;
      // Observation and recovery share the resolved workflow and queue, even if the configured worktree was cleaned up.
      const config = this.observerPath(id);
      const raw: unknown = JSON.parse(await readFile(original, "utf8"));
      if (!isJsonObject(raw)) throw error;
      await writePrivateJson(config, { ...raw, repo: record.primary });
      return { binary, config, env: record.env };
    }
  }

  private async prepare(record: Attempt) {
    record.status = { ...record.status, phase: "preparing", error: undefined, actions: [] };
    await this.save(record);
    const { worktree, clientId } = record.status;
    try {
      const common = await commonDirectory(worktree).catch(() => null);
      if (common !== record.common || !record.base) {
        throw new Error("The implementation worktree is unavailable or has changed. Restore it at the recorded path, then select Resume submission.");
      }
      const commit = await cleanHead(worktree);
      if (record.status.commit && record.status.commit !== commit) throw new Error("The worktree HEAD no longer matches the recorded implementation commit.");
      if (commit === record.base) {
        record.status = { ...record.status, phase: "skipped", error: "The implementation produced no new commit." };
        await this.save(record);
        return;
      }
      const ancestry = await runCommand(git, ["merge-base", "--is-ancestor", record.base, commit], { cwd: worktree });
      if (ancestry.error) throw new Error("The implementation commit must descend from the original worktree commit.");
      record.status = { ...record.status, commit };
      await this.save(record);
      const scope = await selectedScope(record.scope.repository, record.scope);
      const prepared = await prepareConfig(scope, commit, worktree, record.common, record.base);
      if (await cleanHead(worktree) !== commit) throw new Error("The implementation revision changed during CI preparation.");
      if ("skip" in prepared) {
        record.status = { ...record.status, phase: "skipped", error: prepared.skip, commit };
        await this.save(record);
        return;
      }
      await writePrivateJson(this.configPath(clientId), prepared.config);
      record.env = prepared.env;
      record.prepared = true;
      record.preparationFailed = false;
      record.status = { ...record.status, phase: "submitting", commit };
      await this.save(record);
    } catch (error) {
      record.preparationFailed = true;
      record.status = { ...record.status, phase: "failed", error: message(error), actions: ["submit"] };
      await this.save(record);
      return;
    }
    if (!this.closing && !this.removed.has(record.status.threadId)) await this.submitOrReconcile(record, true);
  }

  private async submitOrReconcile(record: Attempt, submit: boolean) {
    const { clientId, commit, worktree } = record.status;
    if (record.prepared !== true || !commit) return;
    try {
      const queue = await this.queue(record, true);
      let job = await jobByReference(queue, clientId);
      let warning: string | undefined;
      if (!job && submit && record.submissionStarted !== true && !this.closing && !this.removed.has(record.status.threadId)) {
        if (await commonDirectory(worktree) !== record.common || await cleanHead(worktree) !== commit) {
          throw new Error("The implementation worktree no longer matches the recorded submission.");
        }
        const submissionQueue = await this.queue(record);
        record.submissionStarted = true;
        await this.save(record);
        const { value, error } = await queueCommand(submissionQueue, ["submit", commit, "--source-worktree", worktree, "--client-reference", clientId], true);
        job = await snapshot(value);
        warning = error?.message;
      }
      if (!job) throw new Error("No retained Telete job matches the recorded submission. A pending result can still become available.");
      if (job.submittedCommit && job.submittedCommit !== commit) throw new Error("Telete returned a job for a different commit.");
      record.status = { ...record.status, phase: "observing", job, error: undefined, warning, lastChecked: Date.now(), unavailable: false, actions: job.actions };
      await this.save(record);
      await this.observe(record);
    } catch (error) {
      const actions: ManagedCiAction[] = record.submissionStarted === true ? ["refresh"] : ["refresh", "submit"];
      record.status = { ...record.status, lastChecked: Date.now(), error: message(error), unavailable: true, actions };
      await this.save(record);
    }
  }

  private async observe(record: Attempt) {
    const previous = record.status.job;
    if (!previous) return;
    try {
      const queue = await this.queue(record, true);
      const { job, members } = await jobStatus(queue, previous.id);
      if (job.retryId) record.status = { ...record.status, job };
      const next = job.retryId ? await linkedRetry(queue, job.id, members, job.retryId) : job;
      if (next.id === previous.id) {
        next.submittedCommit ??= previous.submittedCommit ?? record.status.commit;
        next.resultingCommit ??= previous.resultingCommit;
        next.resultRef ??= previous.resultRef;
      } else {
        record.status.previousJobs = [...(record.status.previousJobs ?? []), job];
      }
      const warning = next.id === previous.id && next.phase === previous.phase ? record.status.warning : undefined;
      record.status = { ...record.status, lastChecked: Date.now(), job: next, warning, error: undefined, unavailable: false, actions: next.actions };
      if (succeeded(next) && record.scope.cleanup) {
        // The pinned Telete includes ignored files in this check. Match only this job's checkout.
        const localFiles = `Job ${next.id} worktree cleanup: worktree has local files or changes: ${record.status.worktree}`;
        const warningForWorktree = next.mergeCleanup?.find(entry => entry === localFiles || entry === `${localFiles}/`);
        if (next.mergedCommit && !warningForWorktree) record.cleanupComplete = true;
        if (record.cleanupComplete !== true) await ManagedCi.cleanup(record).catch(() => null);
        if (record.cleanupComplete === true && warningForWorktree) {
          next.mergeCleanup = next.mergeCleanup?.filter(entry => entry !== warningForWorktree);
        }
      }
      await this.save(record);
    } catch (error) {
      record.status = { ...record.status, lastChecked: Date.now(), error: message(error), unavailable: true, actions: ["refresh"] };
      await this.save(record);
    }
  }

  private static async cleanup(record: Attempt) {
    const { worktree, commit, clientId } = record.status;
    const exists = await stat(worktree).then(() => true, (error: unknown) => {
      if (!isMissingFile(error)) throw error;
      return false;
    });
    if (exists) {
      if (await commonDirectory(worktree) !== record.common) return;
      if (await gitValue(worktree, "symbolic-ref", "HEAD") !== `refs/heads/principia-${clientId}`) return;
      const head = await cleanHead(worktree).catch(() => null);
      if (!head || commit !== head) return;
      const primaryHead = await gitValue(record.primary, "rev-parse", "--verify", "HEAD^{commit}");
      const retained = await runCommand(git, ["merge-base", "--is-ancestor", head, primaryHead], { cwd: record.primary });
      if (retained.error) return;
      const results = new Set([record.status.job?.resultingCommit, record.status.job?.releaseCommit]);
      const refs = await Promise.all([...results].filter(result => result !== undefined && result !== head).map(result =>
        gitValue(record.primary, "for-each-ref", "--format=%(refname)", `--contains=${result}`,
          "refs/heads", "refs/tags", "refs/telete/results", "refs/telete/releases")));
      if (refs.some(ref => ref.length === 0)) return;
      const removed = await runCommand(git, ["worktree", "remove", "--", worktree], { cwd: record.primary });
      if (removed.error) return;
    }
    record.cleanupComplete = true;
  }

  private schedule(delay: number) {
    if (this.closing) return;
    this.timer = setTimeout(() => {
      void this.poll().catch(() => null).finally(() => this.schedule(pollInterval));
    }, delay);
  }

  private async poll() {
    await this.loaded;
    if (this.closing) return;
    const now = Date.now();
    const eligible = [...this.records.values()].filter(record => {
      const { clientId, phase, job, lastChecked } = record.status;
      if (this.working.has(clientId)) return false;
      if (phase === "preparing") return true;
      if (phase === "submitting") return now - (lastChecked ?? 0) >= pollInterval;
      if (phase !== "observing" || !job) return false;
      const settled = terminal(job.releasePhase ?? job.phase);
      if (settled && (succeeded(job) || job.phase === "cancelled")) {
        return succeeded(job) && record.scope.cleanup && record.cleanupComplete !== true && now - (lastChecked ?? 0) >= settledInterval;
      }
      return now - (lastChecked ?? 0) >= (settled ? settledInterval : pollInterval);
    });
    if (eligible.length === 0) return;
    const count = Math.max(0, Math.min(eligible.length, 4 - this.working.size));
    for (let offset = 0; offset < count; offset += 1) {
      const record = eligible[(this.pollCursor + offset) % eligible.length];
      this.background(record.status.clientId, () => {
        if (record.status.phase === "preparing") return this.prepare(record);
        if (record.status.phase === "submitting") return this.submitOrReconcile(record, record.submissionStarted !== true);
        return this.observe(record);
      });
    }
    this.pollCursor = (this.pollCursor + count) % eligible.length;
  }
}
