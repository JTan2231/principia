import type { ManagedCiAction, ManagedCiJob } from "#src/shared/managed-ci";
import { queueCommand, terminal } from "./telete-status";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedJobs } from "./managed-jobs";
import { commitPattern } from "./telete-project";
import { endpointPhase } from "#src/shared/managed-ci";
import { isDefined } from "#src/shared/optional";

const pollInterval = 5000;
const settledInterval = 60_000;
const actionArgs = (job: DeepReadonly<ManagedCiJob>, action: ManagedCiAction, revision?: string): string[] => {
  let target = job.id;
  if (action === "repair" || action === "recover") {
    target = job.responsibleJob ?? job.id;
  }
  const args = [action, target];
  if (action === "repair") {
    if (!isDefined(revision) || !commitPattern.test(revision)) {
      throw new Error("Enter the full commit ID of the committed repair.");
    }
    args.push(revision);
  }
  return args;
};

const observeNow = (record: DeepReadonly<Attempt>, job: DeepReadonly<ManagedCiJob>, elapsed: number): boolean => {
  const phase = endpointPhase(job);
  if (phase === "succeeded") {
    return record.scope.cleanup && record.cleanupComplete !== true && elapsed >= settledInterval;
  }
  if (terminal(phase)) {
    return job.phase !== "cancelled" && elapsed >= settledInterval;
  }
  return elapsed >= pollInterval;
};

const readyToPoll = (record: DeepReadonly<Attempt>, now: number): boolean => {
  const { phase, job, lastChecked = 0 } = record.status;
  if (phase === "preparing") {
    return true;
  }
  if (phase === "readyToSubmit" || phase === "awaitingReceipt") {
    return now - lastChecked >= pollInterval;
  }
  if (phase !== "observing" || !job) {
    return false;
  }
  return observeNow(record, job, now - lastChecked);
};

type JobActions = Readonly<Pick<ManagedJobs, "prepare" | "submitOrReconcile" | "queue" | "observe">>;
interface ActionRequest {
  readonly action: ManagedCiAction;
  readonly revision?: string;
}
const runAction = async (jobs: JobActions, record: Attempt, args: readonly string[]): Promise<void> => {
  const queue = await jobs.queue(record, true);

  try {
    const { error } = await queueCommand(queue, args, true);
    if (error) {
      throw error;
    }
  } finally {
    await jobs.observe(record);
  }
};
const applyJobAction = async (jobs: JobActions, record: Attempt, { action, revision }: ActionRequest): Promise<void> => {
  if (record.status.phase !== "observing") {
    throw new Error("This CI job is not available for that action.");
  }
  const current = record.status.job?.id;
  await jobs.observe(record);
  const { job, unavailable } = record.status;
  if (action === "refresh") {
    return;
  }
  if (!job || job.id !== current || unavailable === true || !job.actions.includes(action)) {
    throw new Error("Telete no longer offers that action.");
  }
  await runAction(jobs, record, actionArgs(job, action, revision));
};
const resumeSubmission = async (jobs: JobActions, record: Attempt): Promise<void> => {
  const { actions, phase } = record.status;
  if (actions.includes("submit")) {
    if (phase === "failed" && record.preparationFailed === true) {
      return jobs.prepare(record);
    }
    if (phase === "readyToSubmit") {
      return jobs.submitOrReconcile(record, "submit");
    }
  }
  throw new Error("This CI attempt is no longer available for submission.");
};
const performAction = async (jobs: JobActions, record: Attempt, { action, revision }: ActionRequest): Promise<void> => {
  const { phase } = record.status;
  if (action === "submit") {
    return resumeSubmission(jobs, record);
  }
  if ((phase === "readyToSubmit" || phase === "awaitingReceipt") && action === "refresh") {
    return jobs.submitOrReconcile(record, action);
  }
  await applyJobAction(jobs, record, { action, revision });
};

export { performAction, pollInterval, readyToPoll };
