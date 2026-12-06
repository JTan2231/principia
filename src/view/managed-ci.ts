import type { ManagedCiEndpoint, ManagedCiSummary } from "../shared/managed-ci";

export const ciEndpointLabels: Record<ManagedCiEndpoint, string> = {
  check: "Individual CI",
  installation: "Local installation",
  deployment: "Deployment",
};

export function ciNeedsAttention(run: ManagedCiSummary): boolean {
  return run.phase === "failed" || run.unavailable === true || Boolean(run.warning) || Boolean(run.job?.mergeCleanup?.length) ||
    run.actions.some(action => action === "repair" || action === "recover" || action === "merge" || action === "retry") ||
    run.job?.phase === "failed" || run.job?.phase === "blocked" || run.job?.releasePhase === "failed";
}
