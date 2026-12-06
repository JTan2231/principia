type ManagedCiEndpoint = "check" | "installation" | "deployment";

interface ManagedCiScope {
  id: string;
  label: string;
  config: string;
  endpoint: ManagedCiEndpoint;
  fingerprint: string;
}

interface ManagedCiOptions {
  repository: string;
  scopes: ManagedCiScope[];
}

type ManagedCiAction = "refresh" | "submit" | "repair" | "recover" | "merge" | "retry" | "cancel";

interface ManagedCiJob {
  id: string;
  phase: string;
  submittedCommit?: string;
  resultingCommit?: string;
  resultRef?: string;
  releaseId?: string;
  releasePhase?: string;
  releaseCommit?: string;
  mergedCommit?: string;
  mergeCleanup?: readonly string[];
  retryId?: string;
  blocker?: string;
  responsibleJob?: string;
  stage?: string;
  diagnosticPath?: string;
  detail?: string;
  actions: readonly ManagedCiAction[];
}

type ManagedCiPhase = "creating" | "implementing" | "preparing" | "submitting" | "observing" | "skipped" | "failed";

interface ManagedCiSummary {
  threadId: string;
  clientId: string;
  repository: string;
  scope: string;
  config: string;
  endpoint: ManagedCiEndpoint;
  worktree: string;
  phase: ManagedCiPhase;
  created: number;
  lastChecked?: number;
  unavailable?: boolean;
  error?: string;
  warning?: string;
  commit?: string;
  job?: ManagedCiJob;
  previousJobs?: readonly ManagedCiJob[];
  actions: readonly ManagedCiAction[];
}

export type {
  ManagedCiAction,
  ManagedCiEndpoint,
  ManagedCiJob,
  ManagedCiOptions,
  ManagedCiPhase,
  ManagedCiScope,
  ManagedCiSummary,
};
