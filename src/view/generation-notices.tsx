import type { ChatWorkspace } from "./use-chat-workspace";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { newDraftKey } from "./use-workspace-navigation";

const GenerationNotices = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { bridge, navigation, conversation, connection, actions, feeds, delivery, settings } = workspace;
const { ready, refresh } = connection;
const { selectedId, selected, newChat } = navigation;
const { ashtrayDraft, isAshtray, generating } = conversation;
const { chat, live, ashtray, projectId } = feeds;
const { busy, run } = actions;
const { drafts, setDraft } = delivery;
const { modelValue, effortValue, permissionValue, setOptions } = settings;

  let deliveryWarning = "Delivery is uncertain. Check saved history before you send this message again.";
if (ashtrayDraft) { deliveryWarning = "Implementation status is uncertain. Check the chat log after reconnecting."; }
return <>
    {live?.phase === "unknown" && <div className="generation-error" role="alert">
      <p>{deliveryWarning}</p>
      {!ashtrayDraft && hasText(chat.error) && hasText(selectedId) && ready && <button type="button" className="text-button"
        onClick={() => {
          const key = newDraftKey(projectId);
          setDraft(key, drafts[selectedId] ?? live.messages.find(item => item.kind === "user")?.text ?? "");
          setDraft(selectedId, "");
          setOptions(selectedId);
          let chatType: "ashtray" | "chat" = "chat";
if (isAshtray) { chatType = "ashtray"; }
newChat(projectId ?? undefined, {
            effort: effortValue === "" ? undefined : effortValue,
            model: modelValue === "" ? undefined : modelValue,
            permissions: permissionValue,
            type: chatType,
          });
        }}>{labels.moveDraftToANewChat}</button>}
    </div>}
    {hasText(live?.error) && live.phase !== "unknown" && <p className="generation-error" role="alert">{live.error}</p>}
    {hasText(ashtray?.error) && <div className="generation-error" role="alert">
      <p>{ashtray.error}</p>
      {ashtray.canRetrySave === true && hasText(selectedId) && selected?.archived === false && ready && <button type="button"
        className="text-button" disabled={generating || busy} onClick={() => {
          void run(async () => {
            await bridge.retryAshtraySave({ threadId: selectedId });
            refresh(selectedId);
          });
        }}>{busy ? "Saving draft…" : "Retry saving draft"}</button>}
    </div>}
  </>;
};

export { GenerationNotices };
