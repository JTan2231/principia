import type { ManagedCiScope } from "../shared/managed-ci";
import AshtrayDraftView, { AshtrayDraftActions } from "./AshtrayDraftView";
import ManagedCiView from "./ManagedCiView";
import { messageFor } from "./feed";
import { permissionLabels } from "./use-chat-settings";
import type { ChatWorkspace } from "./use-chat-workspace";

export function SavedAshtrayDraft({ workspace }: { workspace: ChatWorkspace }) {
  const { ashtrayDraft, review, ci } = workspace.conversation;
  const { activeChat, ashtray } = workspace.feeds;
  const { openChatLink } = workspace.actions;
  if (!ashtrayDraft) return null;
  const approved = ashtray?.approvedDraftName === undefined
    ? activeChat?.approved === true
    : ashtray.approvedDraftName === ashtrayDraft.name;
  return <AshtrayDraftView key={ashtrayDraft.name} draft={ashtrayDraft}
    openLink={openChatLink} review={review.editor}>
    <ManagedCiView runs={ci.runs} approved={approved} act={ci.act} error={ci.readError} />
  </AshtrayDraftView>;
}

export function AshtrayDraftFooter({ workspace }: { workspace: ChatWorkspace }) {
  const { bridge, conversation, connection, navigation, settings, delivery, feeds, viewport } = workspace;
  const { ashtrayDraft, review, ci, stopThreadId, stopping, canChooseAshtrayAccess,
    canApproveAshtray, implementationTurn, implementationComplete } = conversation;
  const { selectedId } = navigation;
  const { live } = feeds;
  const { refresh } = connection;
  const { choosePermissions, permissionValue } = settings;
  const { approvalComments, setResponseError, setSending, setApprovalComment, stopResponse } = delivery;

  // oxlint-disable-next-line react-perf/jsx-no-new-function-as-prop -- Approve the draft and permissions from the current render.
  async function approveAshtrayDraft(threadId: string, ciScope?: ManagedCiScope) {
    if (!canApproveAshtray || !ashtrayDraft) return;
    const comments = approvalComments.get(threadId);
    viewport.follow();
    setResponseError(threadId);
    setSending(threadId, true);
    try {
      await bridge.approveAshtrayDraft({
        threadId, draftName: ashtrayDraft.name, permissions: permissionValue, ciScope,
        ...(comments?.trim() ? { comments } : {}),
      });
      setApprovalComment(threadId);
      refresh(threadId);
    } catch (error) {
      setResponseError(threadId, messageFor(error));
      if (ciScope) ci.refreshPreview();
    } finally {
      setSending(threadId, false);
    }
  }

  if (!ashtrayDraft || !selectedId || implementationComplete ||
    (review.revising && !review.controls.canStop)) return null;

  return <div className="ashtray-chat-footer">
    <AshtrayDraftActions key={selectedId} threadId={selectedId} review={review.controls} stopThreadId={stopThreadId}
      stopping={live?.phase === "stopping" || stopping} comments={approvalComments.get(selectedId) ?? ""}
      canChooseAccess={canChooseAshtrayAccess} permissions={permissionValue} permissionLabels={permissionLabels}
      canApprove={canApproveAshtray} approveAgain={implementationTurn?.status === "completed"}
      onStop={stopResponse} onApprove={approveAshtrayDraft} onChangeComments={setApprovalComment}
      onChangePermissions={choosePermissions}
      ciOptions={ci.options} ciError={ci.error} ciLoading={ci.loading} />
  </div>;
}
