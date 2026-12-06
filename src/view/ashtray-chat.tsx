import { AshtrayDraftActions } from "./ashtray-draft-actions";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import type React from "react";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { permissionLabels } from "./use-chat-settings";

const AshtrayDraftFooter = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { bridge, conversation, connection, navigation, settings, delivery, feeds, viewport } = workspace;
const { ashtrayDraft, review, ci, stopThreadId, stopping, canChooseAshtrayAccess,
    canApproveAshtray, implementationTurn, implementationComplete } = conversation;
const { selected, selectedId } = navigation;
const { live } = feeds;
const { refresh } = connection;
const { choosePermissions, permissionValue } = settings;
const { approvalComments, setResponseError, setSending, setApprovalComment, stopResponse } = delivery;

  const approveAshtrayDraft = async (threadId: string, ciScope?: ManagedCiScope) : Promise<void> => {
    if (!canApproveAshtray || !ashtrayDraft) {return;}
    const comments = approvalComments.get(threadId);
    viewport.follow();
    setResponseError(threadId);
    setSending(threadId, true);
    try {
      await bridge.approveAshtrayDraft({
        ciScope, draftName: ashtrayDraft.name, permissions: permissionValue, threadId,
        ...(hasText(comments?.trim()) ? { comments } : {}),
      });
      setApprovalComment(threadId);
      refresh(threadId);
    } catch (error) {
      setResponseError(threadId, messageFor(error));
      if (ciScope) {ci.refreshPreview();}
    } finally {
      setSending(threadId, false);
    }
  };

  if (!ashtrayDraft || !hasText(selectedId) || selected?.archived === true || implementationComplete ||
    (review.revising && !review.controls.canStop)) {return null;}

  return <div className="ashtray-chat-footer">
    <AshtrayDraftActions key={selectedId} threadId={selectedId} review={review.controls} stopThreadId={stopThreadId}
      stopping={live?.phase === "stopping" || stopping} comments={approvalComments.get(selectedId) ?? ""}
      canChooseAccess={canChooseAshtrayAccess} permissions={permissionValue} permissionLabels={permissionLabels}
      canApprove={canApproveAshtray} approveAgain={implementationTurn?.status === "completed"}
      onStop={stopResponse} onApprove={approveAshtrayDraft} onChangeComments={setApprovalComment}
      onChangePermissions={choosePermissions}
      ciOptions={ci.options} ciError={ci.error} ciLoading={ci.loading} />
  </div>;
};

export { AshtrayDraftFooter };
