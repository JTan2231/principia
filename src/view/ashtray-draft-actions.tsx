import { ApprovalButtons } from "./approval-buttons";
import { CiApprovalPreview } from "./ci-approval-preview";
import type { DraftActionProps } from "./draft-action-props";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const commentRows = 2;
const commentLimit = 65_536;
const stopLabels = { pending: "Stopping…", ready: "Stop response" };

const AshtrayDraftActions = (actions: DraftActionProps): React.ReactNode => {
  const { threadId, review, stopThreadId, stopping, comments, canChooseAccess, permissions,
    onStop, onChangeComments, ciOptions, ciError, ciLoading } = actions;
  const [scopeId, setScopeId] = React.useState("");
  const scope = ciOptions?.scopes.find(candidate => candidate.id === scopeId) ?? ciOptions?.scopes.at(0);
  const stop = React.useCallback(() => {
    if (review.revising) {
      void review.stop();
    } else if (hasText(stopThreadId)) {
      void onStop(stopThreadId);
    }
  }, [onStop, review, stopThreadId]);
  const change = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChangeComments(threadId, event.currentTarget.value);
  }, [onChangeComments, threadId]);
  if (review.revising) {
    return review.canStop && <div className="ashtray-revision-controls">
      <button type="button" className="secondary-button" disabled={review.stopping} onClick={stop}>{labels.stopRevision}</button>
    </div>;
  }
  if (hasText(stopThreadId)) {
    return <button type="button" className="secondary-button" disabled={stopping} onClick={stop}>
      {stopping && stopLabels.pending}{!stopping && stopLabels.ready}
    </button>;
  }
  return <div className="ashtray-approval">
    <label className="ashtray-approval-comments">{labels.approvalCommentsOptional}
      <textarea rows={commentRows} maxLength={commentLimit} disabled={!canChooseAccess} value={comments} onChange={change} />
    </label>
    <CiApprovalPreview scope={scope} options={ciOptions} error={ciError} loading={ciLoading}
      onScopeChange={setScopeId} disabled={!canChooseAccess} />
    <ApprovalButtons actions={actions} scope={scope} />
    {permissions === "read-only" && <p id="ashtray-permissions-help">{labels.selectApprovalAccess}</p>}
    {review.commentsTooLong && <p role="alert">{labels.connectionCommentsLimit}</p>}
  </div>;
};

export { AshtrayDraftActions };
