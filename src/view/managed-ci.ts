import type { ManagedCiSummary } from "./snapshots";
import type { ManagedCiEndpoint } from "#src/shared/managed-ci";

const ciEndpointLabels: Record<ManagedCiEndpoint, string> = {
  check: "Individual CI",
  deployment: "Deployment",
  installation: "Local installation",
};

const ciNeedsAttention = (run: ManagedCiSummary): boolean  => {
  return run.phase === "failed" || run.unavailable === true || Boolean(run.warning) || Boolean(run.job?.mergeCleanup?.length) ||
    run.actions.some(action => action === "repair" || action === "recover" || action === "merge" || action === "retry") ||
    run.job?.phase === "failed" || run.job?.phase === "blocked" || run.job?.releasePhase === "failed";
};

export { ciEndpointLabels, ciNeedsAttention };
