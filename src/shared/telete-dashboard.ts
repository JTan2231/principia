import type { ActiveTurn, CodexJobs, ProcessObservation } from "./active-jobs";

interface ActivityAction {
  kind: string;
  jobId: string;
  threadId?: string;
}

interface ActivityReason {
  kind: string;
  jobId?: string;
  phase?: string;
  stateRoot?: string;
}

interface OperationRoot {
  readonly pid: number;
  readonly started: string;
  readonly operation: string;
}

interface ActivityJob {
  origin?: { profile: string; threadId?: string };
  processRoot?: OperationRoot;
  wakeRoot?: OperationRoot;
  id: string;
  phase: string;
  stage?: string;
  updatedAt: number;
  reason?: ActivityReason;
  retryOf?: string;
  threadId?: string;
}

interface ActivityRelease {
  id: string;
  phase?: string;
  members: readonly { id: string; phase?: string }[];
  membershipPartial: boolean;
  failure?: { job: string; stage: string };
  action?: ActivityAction;
  retryOf?: string;
  retryId?: string;
}

interface ActivityQueueData {
  attention: readonly ActivityAction[];
  running: readonly ActivityJob[];
  waiting: readonly ActivityJob[];
  recentOutcomes: readonly ActivityJob[];
  releases: readonly ActivityRelease[];
}

interface ActivityQueue {
  id: string;
  commonDir?: string;
  stateRoot: string;
  repository: string;
  observedAt: number;
  readDurationMs: number;
  data?: ActivityQueueData;
  error?: string;
  lastSuccessAt?: number;
}

interface ActivitySlot {
  observedAt: number;
  holder: { stateRoot: string; job: string; currentBoot: boolean } | null;
}

interface ActivityTiming {
  startupMs?: number;
  firstRecordMs?: number;
  completedMs?: number;
}

interface ActivityStatus {
  phase: "observing" | "complete" | "partial" | "stopped";
  slot?: ActivitySlot;
  errors: readonly string[];
  timing?: ActivityTiming;
}

interface TeleteDashboardSnapshot {
  codex: CodexJobs;
  processes: ProcessObservation;
  sequence: number;
  status: ActivityStatus;
  queues: readonly ActivityQueue[];
}

interface TeleteJob extends Pick<ActivityJob, "id" | "phase" | "stage" | "updatedAt" | "reason" | "threadId"> {
  readonly title?: string;
}

interface ActiveQueue extends Pick<ActivityQueue, "id" | "stateRoot" | "repository" | "observedAt" | "lastSuccessAt" | "error"> {
  readonly stale: boolean;
  readonly running: readonly TeleteJob[];
  readonly waiting: readonly TeleteJob[];
}

interface ActiveJobsSnapshot {
  readonly capturedAt: number;
  readonly complete: boolean;
  readonly codex: Omit<CodexJobs, "turns"> & {
    readonly stale: boolean;
    readonly turns: readonly (ActiveTurn & { readonly title?: string })[];
  };
  readonly processes: ProcessObservation & { readonly stale: boolean };
  readonly telete: Pick<ActivityStatus, "phase" | "errors"> & { readonly queues: readonly ActiveQueue[] };
}

interface TeleteDashboardUpdate {
  codex?: CodexJobs;
  processes?: ProcessObservation;
  sequence: number;
  status?: ActivityStatus;
  queue?: ActivityQueue;
  removed?: readonly string[];
}

export type {
  ActivityAction, ActivityJob, ActivityQueue, ActivityQueueData, ActivityReason, ActivityRelease, ActivitySlot,
  ActivityStatus, ActivityTiming, ActiveJobsSnapshot, ActiveQueue, TeleteDashboardSnapshot, TeleteDashboardUpdate, TeleteJob,
};
