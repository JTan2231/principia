export type TeleteConfigFile = { path: string; labels: string[] };
export type TeleteConfigDocument = { path: string; source: string; version: string };
export type TeleteConfigSaveResult = { document: TeleteConfigDocument; commit: string | null };

export type TeleteCheckStage = "analyze" | "check";

export type TeleteDryRunStage = {
  stage: TeleteCheckStage;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  error?: string;
};

export type TeleteDryRun = {
  id: string;
  phase: "running" | "succeeded" | "failed" | "cancelled";
  commit?: string;
  stage?: TeleteCheckStage;
  stages: TeleteDryRunStage[];
  error?: string;
};
