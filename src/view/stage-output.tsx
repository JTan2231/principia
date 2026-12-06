import React from "react";
import type { TeleteDryRunStage } from "#src/shared/telete-configuration";
import { editorLabels } from "./telete-editor-labels";
import { hasText } from "#src/shared/text";

const stageLabels = { analyze: "Analysis", check: "Check" } as const;
const stageResult = (stage: Readonly<TeleteDryRunStage>): string => {
  if (stage.timedOut) { return "Timed out"; }
  if (stage.exitCode === 0 && !hasText(stage.error)) { return "Passed"; }
  return "Failed";
};
const StageOutput = ({ stage }: { readonly stage: Readonly<TeleteDryRunStage>; }): React.ReactNode =>
  <details className="telete-stage">
    <summary>{stageLabels[stage.stage]}{editorLabels.separator}{stageResult(stage)}</summary>
    {typeof stage.exitCode === "number" && <p>{editorLabels.exit}{stage.exitCode}</p>}
    {hasText(stage.error) && <p>{stage.error}</p>}
    {stage.stdout !== "" && <><h4>{editorLabels.stdout}</h4><pre>{stage.stdout}</pre></>}
    {stage.stderr !== "" && <><h4>{editorLabels.stderr}</h4><pre>{stage.stderr}</pre></>}
    {!stage.stdout && !stage.stderr && !hasText(stage.error) && <p>{editorLabels.emptyOutput}</p>}
  </details>;
export { StageOutput };
