interface ActivityAction {
  dismissed?: boolean;
  kind: string;
  jobId: string;
  threadId?: string;
}

interface TeleteAttentionDismissal {
  stateRoot: string;
  jobId: string;
  kind: string;
}

interface ActivityReason {
  kind: string;
  jobId?: string;
  phase?: string;
  stateRoot?: string;
}

interface ActivityJob {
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
  sequence: number;
  status: ActivityStatus;
  queues: readonly ActivityQueue[];
}

interface TeleteDashboardUpdate {
  sequence: number;
  status?: ActivityStatus;
  queue?: ActivityQueue;
  removed?: readonly string[];
}

export type {
  ActivityAction, ActivityJob, ActivityQueue, ActivityQueueData, ActivityReason, ActivityRelease, ActivitySlot,
  ActivityStatus, ActivityTiming, TeleteAttentionDismissal, TeleteDashboardSnapshot, TeleteDashboardUpdate,
};
