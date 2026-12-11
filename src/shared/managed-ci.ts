import type { ApprovalRequest } from "./rpc";
import type { DeepReadonly } from "./readonly";
import { isDefined } from "./optional";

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
  observedAt?: number;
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
  operation?: string;
  releaseStage?: string;
  releaseOperation?: string;
  diagnosticPath?: string;
  detail?: string;
  actions: readonly ManagedCiAction[];
}

const managedCiPhases = ["creating", "implementing", "preparing", "readyToSubmit", "awaitingReceipt", "observing", "skipped", "failed"] as const;
type ManagedCiPhase = typeof managedCiPhases[number];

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

interface TimelineEntry {
  description: string;
  timestamp: string | null;
  timeKind: "recorded" | "estimated" | "unknown";
}

interface JobReportContent {
  currentState: string;
  reason: string | null;
  timeline: readonly TimelineEntry[];
  gaps: readonly string[];
}

type JobReportPosition = Pick<ManagedCiJob,
  "id" | "phase" | "stage" | "operation" | "releaseId" | "releasePhase" | "releaseStage" | "releaseOperation" | "retryId"
>;

type JobProgress = Pick<ManagedCiJob, "phase" | "releaseId" | "releasePhase">;

const endpointPhase = (job: Readonly<JobProgress>): string | undefined => {
  if (job.phase === "succeeded" && isDefined(job.releaseId)) {
    return job.releasePhase;
  }
  if (job.releasePhase === "succeeded") {
    return job.phase;
  }
  return job.releasePhase ?? job.phase;
};

interface JobReport {
  observedAt: number;
  job: JobReportPosition;
  content: JobReportContent;
}

interface JobReportState {
  threadId: string;
  clientId: string;
  requestId?: string;
  jobId?: string;
  running: boolean;
  progress?: string;
  approval?: ApprovalRequest;
  error?: string;
  report?: JobReport;
}

const jobReportPosition = ({
  id, phase, stage, operation, releaseId, releasePhase, releaseStage, releaseOperation, retryId,
}: DeepReadonly<JobReportPosition>): JobReportPosition =>
  ({ id, operation, phase, releaseId, releaseOperation, releasePhase, releaseStage, retryId, stage });

const jobReportIsStale = (captured: DeepReadonly<JobReportPosition>, current: DeepReadonly<JobReportPosition>): boolean =>
  captured.id !== current.id || captured.phase !== current.phase ||
  (isDefined(current.stage) && captured.stage !== current.stage) ||
  (isDefined(current.operation) && captured.operation !== current.operation) ||
  (isDefined(current.releaseId) && captured.releaseId !== current.releaseId) ||
  (isDefined(current.releasePhase) && captured.releasePhase !== current.releasePhase) ||
  (isDefined(current.releaseStage) && captured.releaseStage !== current.releaseStage) ||
  (isDefined(current.releaseOperation) && captured.releaseOperation !== current.releaseOperation) ||
  (isDefined(current.retryId) && captured.retryId !== current.retryId);

export { endpointPhase, jobReportIsStale, jobReportPosition, managedCiPhases };

export type {
  JobReport,
  JobReportContent,
  JobReportPosition,
  JobProgress,
  JobReportState,
  TimelineEntry,
  ManagedCiAction,
  ManagedCiEndpoint,
  ManagedCiJob,
  ManagedCiOptions,
  ManagedCiPhase,
  ManagedCiScope,
  ManagedCiSummary,
};
