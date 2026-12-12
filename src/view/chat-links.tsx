import { ChatLink } from "./chat-link";
import type { ChatSummary } from "./snapshots";
import { DeleteChatButton } from "./delete-chat-button";
import type { HistoryProps } from "./chat-sidebar-types";
import React from "react";

const ChatLinks = ({
  items, navigation, ciAttention, listedChats, foldersById, deleteChat, deleteDisabled, closeHistory,
}: Pick<HistoryProps, "navigation" | "ciAttention" | "deleteChat" | "closeHistory"> & {
  readonly items: readonly ChatSummary[];
  readonly listedChats: HistoryProps["feeds"]["listedChats"];
  readonly foldersById: HistoryProps["feeds"]["foldersById"];
  readonly deleteDisabled: boolean;
}): React.ReactNode => {
  const confirmDelete = React.useCallback((item: ChatSummary) => {
    closeHistory();
    deleteChat(item);
  }, [closeHistory, deleteChat]);
  if (items.length === 0) { return false; }
  return <ul>{items.map(item => (
    <li key={item.id} className="chat-history-row">
      <ChatLink item={item} navigation={navigation} attention={ciAttention.has(item.id)} closeHistory={closeHistory}
        project={foldersById.get(item.projectId ?? "")?.name} />
      {!item.id.startsWith("@") && listedChats.has(item.id) && <DeleteChatButton item={item} deleteChat={confirmDelete} disabled={deleteDisabled} />}
    </li>
  ))}</ul>;
};
export { ChatLinks };
