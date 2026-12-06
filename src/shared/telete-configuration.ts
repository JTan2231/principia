interface TeleteConfigFile { path: string; labels: string[]; }
interface TeleteConfigDocument { path: string; source: string; version: string; }
interface TeleteConfigSaveResult { document: TeleteConfigDocument; commit: string | null; }

type TeleteCheckStage = "analyze" | "check";

interface TeleteDryRunStage {
  stage: TeleteCheckStage;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  error?: string;
}

interface TeleteDryRun {
  id: string;
  phase: "running" | "succeeded" | "failed" | "cancelled";
  commit?: string;
  stage?: TeleteCheckStage;
  stages: readonly TeleteDryRunStage[];
  error?: string;
}

export type { TeleteCheckStage, TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult, TeleteDryRun, TeleteDryRunStage };
