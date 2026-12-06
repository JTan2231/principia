import type { ManagedCiAction, ManagedCiEndpoint, ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import type { DeepReadonly } from "#src/shared/readonly";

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

const runPhrase = (run: DeepReadonly<ManagedCiSummary>): string => {
  if (!run.job) {
    return phaseLabels[run.phase];
  }
  if (run.job.phase === "succeeded" && (run.job.releasePhase ?? "succeeded") === "succeeded") {
    return successLabels[run.endpoint];
  }
  return jobPhase(run.job);
};

export { type CiActionHandler, actionLabels, jobPhase, runPhrase };
