import type { CiActionHandler } from "./ci-run-status";
import type { ManagedCiAction } from "#src/shared/managed-ci";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { actionLabels } from "./ci-run-status";
import { labels } from "./labels";
import { useCiAction } from "./use-ci-action";

const hashLength = 64;
const working = "Working…";
const CiActionButtons = ({ run, act }: { readonly run: ManagedCiSummary; readonly act: CiActionHandler; }): React.ReactNode => {
  const state = useCiAction(run, act);
  const { confirmation, onBack, onConfirm, pending, request, setRevision } = state;
  const select = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const action = run.actions.find(item => item === event.currentTarget.value);
    if (action) {
      request(action);
    }
  }, [request, run.actions]);
  const edit = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setRevision(event.currentTarget.value);
  }, [setRevision]);
  const button = (action: ManagedCiAction): React.ReactNode =>
    <button key={action} type="button" value={action} className="secondary-button" disabled={Boolean(pending)} onClick={select}>
      {pending === action && working}{pending !== action && actionLabels[action]}
    </button>;
  const repairField = confirmation === "repair" && <label>{labels.repairCommitSha}
    <input type="text" maxLength={hashLength} value={state.revision} onChange={edit} /></label>;
  const controls = confirmation !== "" && run.actions.includes(confirmation) && <div className="ci-actions">
    {repairField}
    <button type="button" className="primary-button" disabled={!state.valid || Boolean(pending)} onClick={onConfirm}>
      {labels.confirm}{actionLabels[confirmation].toLowerCase()}
    </button>
    <button type="button" className="text-button" disabled={Boolean(pending)} onClick={onBack}>{labels.back}</button>
  </div>;
  return <>
    {run.actions.length > 0 && <div className="ci-actions">{run.actions.map(button)}</div>}
    {controls}
    {state.error !== "" && <p role="alert">{state.error}</p>}
  </>;
};
export { CiActionButtons };
