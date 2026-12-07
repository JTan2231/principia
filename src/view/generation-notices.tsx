import { emptyDraft, recoveredDraft } from "./message-draft";
import type { ChatWorkspace } from "./use-chat-workspace";
import React from "react";
import { conversationOptions } from "./message-options";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { newDraftKey } from "./use-navigation";
import { optionalAttribute } from "./optional-attribute";

const useRecovery = (workspace: ChatWorkspace): { readonly retrySave: () => void; readonly recoverDraft: () => void } => {
  const { bridge, discussionSourceId, connection: { refresh }, navigation: { selectedId, newChat }, conversation: { isAshtray }, feeds: { live, projectId }, actions: { run }, delivery: { drafts, setDraft }, settings: { modelValue, effortValue, permissionValue, setOptions } } = workspace;
  const retrySave = React.useCallback(() => {
    if (!hasText(selectedId)) { return; }
    void run(async () => {
      await bridge.retryAshtraySave({ threadId: selectedId });
      refresh(selectedId);
    });
  }, [bridge, refresh, run, selectedId]);

  const recoveryProject = optionalAttribute(!hasText(discussionSourceId), projectId ?? "");
  const recoverDraft = React.useCallback(() => {
    if (!hasText(selectedId) || !live) { return; }
    const key = newDraftKey(recoveryProject);
    setDraft(key, recoveredDraft(drafts[selectedId], live.messages.find(item => item.kind === "user")));
    setDraft(selectedId, emptyDraft);
    setOptions(selectedId);
    let chatType: "ashtray" | "chat" = "chat";
    if (isAshtray) { chatType = "ashtray"; }
    newChat(recoveryProject, {
      ...conversationOptions(modelValue, effortValue),
      permissions: permissionValue,
      type: chatType,
    });
  }, [drafts, effortValue, isAshtray, live, modelValue, newChat, permissionValue, recoveryProject, selectedId, setDraft, setOptions]);

  return { recoverDraft, retrySave };
};

const deliveryWarning = (ashtrayDraft: boolean): string => {

  if (ashtrayDraft) { return "Implementation status is uncertain. Check the chat log after reconnecting."; }
  return "Delivery is uncertain. Check saved history before you send this message again.";
};

const GenerationNotices = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { conversation: { ashtrayDraft, generating }, actions: { busy }, connection: { ready }, navigation: { selectedId }, feeds: { chat, live, ashtray } } = workspace;
  const { retrySave, recoverDraft } = useRecovery(workspace);
  const generationError = live?.phase === "unknown" && <div className="generation-error" role="alert">
    <p>{deliveryWarning(Boolean(ashtrayDraft))}</p>
    {!ashtrayDraft && hasText(chat.error) && hasText(selectedId) && ready && <button type="button" className="text-button"
      disabled={workspace.delivery.drafts[selectedId]?.staging === true} onClick={recoverDraft}>{labels.moveDraftToANewChat}</button>}
  </div>;
  let saveLabel = "Retry saving draft";
  if (busy) { saveLabel = "Saving draft…"; }
  const generationErrorContent = hasText(ashtray?.error) && <div className="generation-error" role="alert">
    <p>{ashtray.error}</p>
    {ashtray.canRetrySave === true && hasText(selectedId) && ready && <button type="button"
      className="text-button" disabled={generating || busy} onClick={retrySave}>{saveLabel}</button>}
  </div>;
  return <>
    {generationError}
    {hasText(live?.error) && live.phase !== "unknown" && <p className="generation-error" role="alert">{live.error}</p>}
    {generationErrorContent}
  </>;
};

export { GenerationNotices };
