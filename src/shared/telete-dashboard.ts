interface TeleteDashboardJob {
  id: string;
  phase: string;
  threadId?: string;
}

interface TeleteDashboardQueue {
  id: string;
  repository: string;
  active?: TeleteDashboardJob;
  queued: TeleteDashboardJob[];
  error?: string;
}

interface TeleteDashboardSnapshot {
  queues: TeleteDashboardQueue[];
  projectError?: string;
}

export type { TeleteDashboardJob, TeleteDashboardQueue, TeleteDashboardSnapshot };
