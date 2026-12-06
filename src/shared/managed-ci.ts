export type ManagedCiEndpoint = "check" | "installation" | "deployment";

export type ManagedCiScope = {
  id: string;
  label: string;
  config: string;
  endpoint: ManagedCiEndpoint;
  fingerprint: string;
};

export type ManagedCiOptions = {
  repository: string;
  scopes: ManagedCiScope[];
};

export type ManagedCiAction = "refresh" | "submit" | "repair" | "recover" | "merge" | "retry" | "cancel";

export type ManagedCiJob = {
  id: string;
  phase: string;
  submittedCommit?: string;
  resultingCommit?: string;
  resultRef?: string;
  releaseId?: string;
  releasePhase?: string;
  releaseCommit?: string;
  mergedCommit?: string;
  mergeCleanup?: string[];
  retryId?: string;
  blocker?: string;
  responsibleJob?: string;
  stage?: string;
  diagnosticPath?: string;
  detail?: string;
  actions: ManagedCiAction[];
};

export type ManagedCiPhase = "creating" | "implementing" | "preparing" | "submitting" | "observing" | "skipped" | "failed";

export type ManagedCiSummary = {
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
  previousJobs?: ManagedCiJob[];
  actions: ManagedCiAction[];
};
