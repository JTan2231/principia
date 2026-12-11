import type { ManagedCiAction, ManagedCiJob } from "#src/shared/managed-ci";
import { cleanHead, cleanupWorktree } from "./managed-worktree";
import { commonDirectory, git, selectedScope } from "./telete-project";
import { jobByReference, jobStatus, queueCommand, snapshot, succeeded } from "./telete-status";
import { message, updateStatus } from "./managed-attempt";
import { prepareConfig, readConfig, writeObserverConfig } from "./telete-config";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteQueue } from "./telete-status";
import type { TeleteReportEvidence } from "./telete-report";
import { isDefined } from "#src/shared/optional";
import { linkedRetry } from "./telete-retry";
import { reportEvidence } from "./telete-report";
import { runCommand } from "./telete-runtime";
import { writePrivateJson } from "./private-json";

const beginPreparation = (record: Attempt): void => {
  updateStatus(record, { actions: [], phase: "preparing" });
  delete record.status.error;
};

interface Revision {
  readonly base: string;
  readonly commit: string;
  readonly common: string;
  readonly worktree: string;
}

const inspectRevision = async (record: DeepReadonly<Attempt>): Promise<Revision> => {
  const { worktree } = record.status;
  const common = await commonDirectory(worktree).catch(() => "");
  if (common !== record.common || !isDefined(record.base) || !record.base) {
    throw new Error(
      "The implementation worktree is unavailable or has changed. Restore it at the recorded path, then select Resume submission.",
    );
  }
  const commit = await cleanHead(worktree);
  if (isDefined(record.status.commit) && record.status.commit && record.status.commit !== commit) {
    throw new Error("The worktree HEAD no longer matches the recorded implementation commit.");
  }
  return { base: record.base, commit, common, worktree };
};

const checkAncestry = async (revision: Revision): Promise<void> => {
  const result = await runCommand(git, ["merge-base", "--is-ancestor", revision.base, revision.commit], { cwd: revision.worktree });
  if (result.error) {
    throw new Error("The implementation commit must descend from the original worktree commit.");
  }
};

type SubmissionIntent = "submit" | "refresh";

interface JobReceipt {
  job: ManagedCiJob;
  warning?: string;
}
const saveJob = (record: Attempt, job: DeepReadonly<ManagedCiJob>, warning?: string): void => {
  updateStatus(record, { actions: job.actions, job, lastChecked: Date.now(), phase: "observing", unavailable: false, warning });
  delete record.status.error;
};

const finishCleanup = async (record: Attempt, job: DeepReadonly<ManagedCiJob>): Promise<void> => {
  const localFiles = `Job ${job.id} worktree cleanup: worktree has local files or changes: ${record.status.worktree}`;
  const warning = job.mergeCleanup?.find((entry) => entry === localFiles || entry === `${localFiles}/`);
  if (isDefined(job.mergedCommit) && job.mergedCommit && !isDefined(warning)) {
    record.cleanupComplete = true;
  }
  if (record.cleanupComplete !== true && (await cleanupWorktree(record).catch(() => false))) {
    record.cleanupComplete = true;
  }
  if (record.cleanupComplete === true && isDefined(warning)) {
    record.status.job = { ...job, mergeCleanup: job.mergeCleanup?.filter((entry) => entry !== warning) };
  }
};

interface JobHost {
  readonly owner: string;
  readonly configPath: (id: string) => string;
  readonly observerPath: (id: string) => string;
  readonly save: (record: Attempt) => Promise<void>;
  readonly isActive: (threadId: string) => boolean;
  readonly binary: () => Promise<string>;
}

class ManagedJobs {
  private readonly host: JobHost;

  public constructor(host: JobHost) {
    this.host = host;
  }

  public async queueConfig(record: DeepReadonly<Attempt>, observer: boolean): Promise<string> {
    const original = this.host.configPath(record.status.clientId);
    try {
      await readConfig(original, record.common);
      return original;
    } catch (error) {
      if (!observer || (await commonDirectory(record.primary)) !== record.common) {
        throw error;
      }
      const config = this.host.observerPath(record.status.clientId);
      await writeObserverConfig(original, config, record.primary);
      return config;
    }
  }

  public async queue(record: DeepReadonly<Attempt>, observer = false): Promise<TeleteQueue> {
    const binary = await this.host.binary();
    const config = await this.queueConfig(record, observer);
    return { binary, config, env: { ...record.env, PRINCIPIA_OWNER_PROFILE: this.host.owner, PRINCIPIA_OWNER_THREAD: record.status.threadId } };
  }

  public async reportEvidence(record: DeepReadonly<Attempt>): Promise<TeleteReportEvidence> {
    return reportEvidence(record, async () => {
      const { binary, config } = await this.queue(record, true);
      return { binary, config };
    });
  }

  private async persistPreparation(record: Attempt, revision: Revision): Promise<void> {
    const scope = await selectedScope(record.scope.repository, record.scope);
    const prepared = await prepareConfig(scope, revision);
    if ((await cleanHead(revision.worktree)) !== revision.commit) {
      throw new Error("The implementation revision changed during CI preparation.");
    }
    if ("skip" in prepared) {
      updateStatus(record, { error: prepared.skip, phase: "skipped" });
    } else {
      await writePrivateJson(this.host.configPath(record.status.clientId), prepared.config);
      Object.assign(record, { env: prepared.env, preparationFailed: false, prepared: true });
      updateStatus(record, { phase: "readyToSubmit" });
    }
    await this.host.save(record);
  }

  private async prepareRevision(record: Attempt): Promise<void> {
    const revision = await inspectRevision(record);
    if (revision.commit === revision.base) {
      updateStatus(record, { error: "The implementation produced no new commit.", phase: "skipped" });
      await this.host.save(record);
      return;
    }
    await checkAncestry(revision);
    updateStatus(record, { commit: revision.commit });
    await this.host.save(record);
    await this.persistPreparation(record, revision);
  }

  public async prepare(record: Attempt): Promise<void> {
    beginPreparation(record);
    await this.host.save(record);
    try {
      await this.prepareRevision(record);
    } catch (error) {
      record.preparationFailed = true;
      updateStatus(record, { actions: ["submit"], error: message(error), phase: "failed" });
      await this.host.save(record);
      return;
    }
    if (record.status.phase === "readyToSubmit" && this.host.isActive(record.status.threadId)) {
      await this.submitOrReconcile(record, "submit");
    }
  }

  private requireActive(threadId: string): void {
    if (!this.host.isActive(threadId)) {
      throw new Error("The CI attempt is no longer active.");
    }
  }

  private async persistAwaitingReceipt(record: Attempt): Promise<void> {
    const pending: Attempt = { ...record, submissionStartedAt: Date.now() };
    updateStatus(pending, { actions: [], phase: "awaitingReceipt", unavailable: false });
    delete pending.status.error;
    await this.host.save(pending);
    Object.assign(record, pending);
  }

  private async submit(record: Attempt, commit: string): Promise<JobReceipt> {
    const { worktree, clientId, threadId } = record.status;
    if ((await commonDirectory(worktree)) !== record.common || (await cleanHead(worktree)) !== commit) {
      throw new Error("The implementation worktree no longer matches the recorded submission.");
    }
    const queue = await this.queue(record);
    this.requireActive(threadId);
    await this.persistAwaitingReceipt(record);
    this.requireActive(threadId);
    const { value, error } = await queueCommand(
      queue,
      ["submit", commit, "--source-worktree", worktree, "--client-reference", clientId],
      true,
    );
    return { job: await snapshot(value), warning: error?.message };
  }

  private async receipt(record: Attempt, commit: string, intent: SubmissionIntent): Promise<JobReceipt> {
    const queue = await this.queue(record, true);
    const job = await jobByReference(queue, record.status.clientId);
    if (job) {
      return { job };
    }
    if (intent === "submit" && record.status.phase === "readyToSubmit") {
      return this.submit(record, commit);
    }
    throw new Error("No retained Telete job matches the recorded submission. A pending result can still become available.");
  }

  private async acceptReceipt(record: Attempt, { job, warning }: DeepReadonly<JobReceipt>, commit: string): Promise<void> {
    if (isDefined(job.submittedCommit) && job.submittedCommit && job.submittedCommit !== commit) {
      throw new Error("Telete returned a job for a different commit.");
    }
    saveJob(record, job, warning);
    await this.host.save(record);
    await this.observe(record);
  }

  public async submitOrReconcile(record: Attempt, intent: SubmissionIntent): Promise<void> {
    const { phase, commit } = record.status;
    if ((phase !== "readyToSubmit" && phase !== "awaitingReceipt") || !isDefined(commit) || !commit) {
      return;
    }
    try {
      await this.acceptReceipt(record, await this.receipt(record, commit, intent), commit);
    } catch (error) {
      const actions: ManagedCiAction[] = ["refresh"];
      if (record.status.phase === "readyToSubmit") {
        actions.push("submit");
      }
      updateStatus(record, { actions, error: message(error), lastChecked: Date.now(), unavailable: true });
      await this.host.save(record);
    }
  }

  private async nextJob(record: Attempt, previous: DeepReadonly<ManagedCiJob>): Promise<ManagedCiJob> {
    const queue = await this.queue(record, true);
    const { job, members } = await jobStatus(queue, previous.id);
    let next = job;
    if (isDefined(job.retryId) && job.retryId) {
      updateStatus(record, { job });
      next = await linkedRetry(queue, { id: job.id, members, retryId: job.retryId });
    }
    if (next.id !== previous.id) {
      record.status.previousJobs = [...(record.status.previousJobs ?? []), job];
      return next;
    }
    return {
      ...next,
      resultRef: next.resultRef ?? previous.resultRef,
      resultingCommit: next.resultingCommit ?? previous.resultingCommit,
      submittedCommit: next.submittedCommit ?? previous.submittedCommit ?? record.status.commit,
    };
  }

  private async saveObservation(record: Attempt, previous: DeepReadonly<ManagedCiJob>): Promise<void> {
    const next = await this.nextJob(record, previous);
    const receipt: JobReceipt = { job: next };
    if (next.id === previous.id && next.phase === previous.phase) {
      receipt.warning = record.status.warning;
    }
    saveJob(record, next, receipt.warning);
    if (succeeded(next) && record.scope.cleanup) {
      await finishCleanup(record, next);
    }
    await this.host.save(record);
  }

  public async observe(record: Attempt): Promise<void> {
    const previous = record.status.job;
    if (!previous) {
      return;
    }
    try {
      await this.saveObservation(record, previous);
    } catch (error) {
      updateStatus(record, { actions: ["refresh"], error: message(error), lastChecked: Date.now(), unavailable: true });
      await this.host.save(record);
    }
  }
}

export { ManagedJobs };
