import type { JobProgress, ManagedCiAction, ManagedCiEndpoint, ManagedCiSummary } from "#src/shared/managed-ci";
import type { DeepReadonly } from "#src/shared/readonly";
import { ciNeedsAttention } from "./managed-ci";
import { endpointPhase } from "#src/shared/managed-ci";
import { isDefined } from "#src/shared/optional";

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
  awaitingReceipt: "Waiting for Telete receipt",
  creating: "Creating worktree",
  failed: "CI needs attention",
  implementing: "Waiting for implementation",
  observing: "Waiting for job status",
  preparing: "Preparing CI",
  readyToSubmit: "Ready to submit",
  skipped: "CI skipped",
};
const jobPhase = (job: Readonly<JobProgress>): string => {
  const phase = endpointPhase(job);
  if (!isDefined(phase)) { return "Waiting for release status"; }
  return phase.replaceAll("_", " ").replace(/^./u, char => char.toUpperCase());
};

type CiStatusTone = "attention" | "in-progress" | "neutral" | "success";

const ciStatusTone = ({ phase, attention = false, skipped = false, succeeded = phase === "succeeded" }: {
  readonly phase?: string;
  readonly attention?: boolean;
  readonly skipped?: boolean;
  readonly succeeded?: boolean;
}): CiStatusTone => {
  if (attention || phase === "failed" || phase === "blocked") {
    return "attention";
  }
  if (skipped || phase === "cancelled") {
    return "neutral";
  }
  if (succeeded) {
    return "success";
  }
  return "in-progress";
};

interface CiRunStatus {
  readonly label: string;
  readonly tone: CiStatusTone;
}

const runStatus = (run: DeepReadonly<ManagedCiSummary>): CiRunStatus => {
  const { job } = run;
  const phase = job && endpointPhase(job);
  const succeeded = phase === "succeeded";
  let label = phaseLabels[run.phase];
  if (succeeded) {
    label = successLabels[run.endpoint];
  } else if (job) {
    label = jobPhase(job);
  }
  if (run.unavailable === true) {
    label = `Last observed · ${label}`;
  }
  return { label, tone: ciStatusTone({ attention: ciNeedsAttention(run), phase, skipped: run.phase === "skipped", succeeded }) };
};

export { type CiActionHandler, type CiStatusTone, actionLabels, ciStatusTone, jobPhase, runStatus };
