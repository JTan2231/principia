import type { ChatSummary } from "./snapshots";
import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { displayName } from "./conversation";
import { labels } from "./labels";

const DeleteChatButton = ({ item, deleteChat, disabled }: Pick<SidebarProps, "deleteChat"> & {
  readonly item: ChatSummary;
  readonly disabled: boolean;
}): React.ReactNode => {
  const label = `${labels.deleteChat} “${displayName(item)}”`;
  const confirmDeletion = React.useCallback(() => { deleteChat(item); }, [deleteChat, item]);
  return <button type="button" className="icon-button chat-history-delete" aria-label={label}
    title={label} onClick={confirmDeletion} disabled={disabled}>
    <Icon name="trash" size={16} />
  </button>;
};

export { DeleteChatButton };
