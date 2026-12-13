import { AshtrayDraftActions } from "./ashtray-draft-actions";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import React from "react";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { permissionLabels } from "./use-chat-settings";
import { settleRequest } from "./settle-request";

const useApproveDraft = ({
  bridge, viewport, connection: { refresh },
  conversation: { ashtrayDraft, canApproveAshtray, ci, review: { controls: { connectionComments } } },
  settings: { permissionValue }, delivery: { approvalComments, setResponseError, setSending, setApprovalComment },
}: ChatWorkspace): (threadId: string, ciScope?: Readonly<ManagedCiScope>) => Promise<void> =>
  React.useCallback(async (threadId: string, ciScope?: Readonly<ManagedCiScope>): Promise<void> => {
    if (!canApproveAshtray || !ashtrayDraft) { return; }
    const comments = approvalComments.get(threadId);
    viewport.follow();
    setResponseError(threadId);
    setSending(threadId, true);
    await settleRequest(async () => {
      const request: Parameters<typeof bridge.approveAshtrayDraft>[0] = { ciScope, draftName: ashtrayDraft.name, permissions: permissionValue, threadId };
      if (hasText(comments?.trim())) { request.comments = comments; }
      if (connectionComments.length > 0) { request.connectionComments = connectionComments; }
      await bridge.approveAshtrayDraft(request);
      setApprovalComment(threadId);
      refresh(threadId);
    }, (error) => {
      setResponseError(threadId, messageFor(error));
      if (ciScope) { ci.refreshPreview(); }
    }, () => {
      setSending(threadId, false);
    });
  }, [approvalComments, ashtrayDraft, bridge, canApproveAshtray, ci, connectionComments, permissionValue, refresh, setApprovalComment, setResponseError, setSending, viewport]);

const AshtrayDraftFooter = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { conversation, navigation: { selectedId }, settings: { choosePermissions, permissionValue }, delivery: { approvalComments, setApprovalComment, stopResponse }, feeds: { live } } = workspace;
  const { ashtrayDraft, review, ci, stopThreadId, stopping, canChooseAshtrayAccess, canApproveAshtray, implementationReadOnly, implementationComplete } = conversation;
  const approveAshtrayDraft = useApproveDraft(workspace);
  if (!ashtrayDraft || !hasText(selectedId) || implementationComplete ||
    (review.revising && !review.controls.canStop)) { return false; }

  return <div className="ashtray-chat-footer">
    <AshtrayDraftActions key={selectedId} threadId={selectedId} review={review.controls} stopThreadId={stopThreadId}
      stopping={live?.phase === "stopping" || stopping} comments={approvalComments.get(selectedId) ?? ""}
      canChooseAccess={canChooseAshtrayAccess} permissions={permissionValue} permissionLabels={permissionLabels}
      canApprove={canApproveAshtray} approveAgain={implementationReadOnly}
      onStop={stopResponse} onApprove={approveAshtrayDraft} onChangeComments={setApprovalComment}
      onChangePermissions={choosePermissions}
      ciOptions={ci.options} ciError={ci.error} ciLoading={ci.loading} />
  </div>;
};

export { AshtrayDraftFooter };
