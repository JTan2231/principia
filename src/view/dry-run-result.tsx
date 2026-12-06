import type { DryRunState } from "./use-dry-run";
import React from "react";
import { StageOutput } from "./stage-output";
import type { TeleteDryRun } from "#src/shared/telete-configuration";
import { editorLabels } from "./telete-editor-labels";
import { hasText } from "#src/shared/text";
import { optionalAttribute } from "./optional-attribute";

const statusLabel = ({ phase, stage }: Readonly<Pick<TeleteDryRun, "phase" | "stage">>): string => {
  if (phase === "running") {
    if (stage === "analyze") { return editorLabels.runningAnalysis; }
    if (stage === "check") { return editorLabels.runningCheck; }
    return editorLabels.preparing;
  }
  const statuses = { cancelled: editorLabels.cancelled, failed: editorLabels.failed, succeeded: editorLabels.passed };
  return statuses[phase];
};
const DryRunResult = ({ state, currentPath, currentSource }: {
  readonly state: DryRunState; readonly currentPath?: string; readonly currentSource?: string;
}): React.ReactNode => {
  const { current, running, cancelling, cancelError, handleCancel } = state;
  if (!current) { return false; }
  const { path, run, source } = current;
  const heading = <div className="telete-result-heading">
    <output className={optionalAttribute(run.phase === "failed", "dialog-error")}><strong>{statusLabel(run)}</strong></output>
    {running && <button type="button" className="secondary-button" disabled={cancelling} onClick={handleCancel}>
      {cancelling && editorLabels.cancelling}{!cancelling && editorLabels.cancel}
    </button>}
  </div>;
  const commit = hasText(run.commit) && <>{editorLabels.commitPrefix}<code>{run.commit}</code></>;
  return <section className="telete-result" aria-label="Dry run result">
    {heading}<p><code>{path}</code>{commit}</p>
    {path === currentPath && currentSource !== source && <p>{editorLabels.earlierSource}</p>}
    {hasText(run.error) && <p className="dialog-error" role="alert">{run.error}</p>}
    {running && hasText(cancelError) && <p className="dialog-error" role="alert">{cancelError}</p>}
    {run.stages.map(stage => <StageOutput key={stage.stage} stage={stage} />)}
  </section>;
};
export { DryRunResult };
