import type { ManagedCiAction, ManagedCiEndpoint, ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import type { DeepReadonly } from "#src/shared/readonly";
import { ciNeedsAttention } from "./managed-ci";

type CiActionHandler = (run: DeepReadonly<ManagedCiSummary>, action: ManagedCiAction, revision?: string) => Promise<void>;
const actionLabels: Record<ManagedCiAction, string> = {
  cancel: "Request cancellation",
  merge: "Authorize merge",
  recover: "Recover job",
  refresh: "Refresh status",
  repair: "Accept committed repair",
  retry: "Retry shared release",
  submit: "Resume submission",
};
const successLabels: Record<ManagedCiEndpoint, string> = {
  check: "Individual CI passed",
  deployment: "Deployment succeeded",
  installation: "Principia installed",
};
const phaseLabels: Record<ManagedCiSummary["phase"], string> = {
  creating: "Creating worktree",
  failed: "CI needs attention",
  implementing: "Waiting for implementation",
  observing: "Waiting for job status",
  preparing: "Preparing CI",
  skipped: "CI skipped",
  submitting: "Submitting to Telete",
};
const jobPhase = (job: DeepReadonly<Pick<ManagedCiJob, "phase" | "releasePhase">>): string =>
  (job.releasePhase ?? job.phase).replaceAll("_", " ").replace(/^./u, char => char.toUpperCase());

interface CiRunStatus {
  readonly label: string;
  readonly tone: "attention" | "in-progress" | "neutral" | "success";
}

const runTone = (run: DeepReadonly<ManagedCiSummary>, succeeded: boolean): CiRunStatus["tone"] => {
  if (ciNeedsAttention(run)) {
    return "attention";
  }
  const phase = run.job?.releasePhase ?? run.job?.phase;
  if (run.phase === "skipped" || phase === "cancelled") {
    return "neutral";
  }
  if (succeeded) {
    return "success";
  }
  return "in-progress";
};

const runStatus = (run: DeepReadonly<ManagedCiSummary>): CiRunStatus => {
  const { job } = run;
  const succeeded = job?.phase === "succeeded" && (job.releasePhase ?? job.phase) === "succeeded";
  let label = phaseLabels[run.phase];
  if (succeeded) {
    label = successLabels[run.endpoint];
  } else if (job) {
    label = jobPhase(job);
  }
  if (run.unavailable === true) {
    label = `Last observed · ${label}`;
  }
  return { label, tone: runTone(run, succeeded) };
};

export { type CiActionHandler, actionLabels, jobPhase, runStatus };
