import { ChatLink } from "./chat-link";
import type { ChatSummary } from "./snapshots";
import { DeleteChatButton } from "./delete-chat-button";
import type { HistoryProps } from "./chat-sidebar-types";
import React from "react";

const ChatLinks = ({
  items, navigation, ciAttention, listedChats, deleteChat, deleteDisabled,
}: Pick<HistoryProps, "navigation" | "ciAttention" | "deleteChat"> & {
  readonly items: readonly ChatSummary[];
  readonly listedChats: HistoryProps["feeds"]["listedChats"];
  readonly deleteDisabled: boolean;
}): React.ReactNode => {
  if (items.length === 0) { return false; }
  return <ul>{items.map(item => (
    <li key={item.id} className="chat-history-row">
      <ChatLink item={item} navigation={navigation} attention={ciAttention.has(item.id)} />
      {listedChats.has(item.id) && <DeleteChatButton item={item} deleteChat={deleteChat} disabled={deleteDisabled} />}
    </li>
  ))}</ul>;
};
export { ChatLinks };
