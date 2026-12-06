import type { DraftActionProps } from "./draft-action-props";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import React from "react";
import { optionalAttribute } from "./optional-attribute";

const actionText = {
  approve: "Approve with CI",
  approveAgain: "Approve again with CI",
  implement: "Implementation only",
  implementAgain: "Implement again without managed CI",
  retry: "Retry saving revision",
  revise: "Revise",
};
const implementationButton = (scope?: Readonly<ManagedCiScope>): string => {
  if (scope) {
    return "secondary-button";
  }
  return "primary-button";
};

const ApprovalButtons = ({ actions, scope }: {
  readonly actions: DraftActionProps;
  readonly scope?: Readonly<ManagedCiScope>;
}): React.ReactNode => {
  const { approveAgain, canApprove, canChooseAccess, onApprove, onChangePermissions,
    permissionLabels, permissions, review, threadId } = actions;
  const change = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    onChangePermissions(event.currentTarget.value);
  }, [onChangePermissions]);
  const revise = React.useCallback(() => { void review.revise(); }, [review]);
  const implement = React.useCallback(() => { void onApprove(threadId); }, [onApprove, threadId]);
  const approve = React.useCallback(() => { void onApprove(threadId, scope); }, [onApprove, scope, threadId]);
  const choices = Object.entries(permissionLabels).map(([value, label]: readonly [string, string]) => <option key={value} value={value}>{label}</option>);
  const retrying = review.revision?.canRetrySave === true;
  return <div className="ashtray-approval-actions">
    <select className="settings-picker" aria-label="Implementation permissions" disabled={!canChooseAccess}
      value={permissions} aria-describedby={optionalAttribute(permissions === "read-only", "ashtray-permissions-help")} onChange={change}>
      {choices}
    </select>
    {review.showRevise && <button type="button" className="secondary-button" disabled={!review.canRevise} onClick={revise}>
      {retrying && actionText.retry}{!retrying && actionText.revise}
    </button>}
    <button type="button" className={implementationButton(scope)} disabled={!canApprove} onClick={implement}>
      {approveAgain && actionText.implementAgain}{!approveAgain && actionText.implement}
    </button>
    {scope && <button type="button" className="primary-button" disabled={!canApprove} onClick={approve}>
      {approveAgain && actionText.approveAgain}{!approveAgain && actionText.approve}
    </button>}
  </div>;
};
export { ApprovalButtons };
