type TurnActivityStatus = "running" | "completed" | "failed" | "declined" | "interrupted";

interface ActiveTurn {
  readonly threadId: string;
  readonly turnId: string;
  readonly label: string;
  readonly chatId?: string;
  readonly parentTurnId?: string;
  readonly parentThreadId?: string;
  readonly parentLabel?: string;
  readonly activity?: {
    readonly label: string;
    readonly status?: TurnActivityStatus;
    readonly text: string;
  };
  readonly message?: string;
}

interface CodexJobs {
  readonly connecting?: boolean;
  readonly error?: string;
  readonly pid?: number;
  readonly turns: readonly ActiveTurn[];
}

interface AgentProcess {
  readonly id: string;
  readonly pid: number;
  readonly label: string;
  readonly parentLabel?: string;
  readonly parentId?: string;
  readonly jobId?: string;
  readonly stateRoot?: string;
  readonly serverPid?: number;
}

interface ProcessObservation {
  readonly agents: readonly AgentProcess[];
  readonly error?: string;
  readonly observedAt?: number;
}

export type { ActiveTurn, AgentProcess, CodexJobs, ProcessObservation, TurnActivityStatus };
