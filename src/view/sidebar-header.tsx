import { Icon } from "./icon";
import React from "react";
import { SidebarBrand } from "./sidebar-brand";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";

const SidebarHeader = ({ newChat }: Pick<SidebarProps["navigation"], "newChat">): React.ReactNode => {
  const handleNewChat = React.useCallback(() => { newChat(); }, [newChat]);
  const newChatButton = <button className="new-chat-button" type="button" onClick={handleNewChat}>
    <Icon name="plus" size={19} />
    <span>{labels.newChat}</span>
  </button>;
  return <div className="sidebar-header">
    <SidebarBrand />
    {newChatButton}
  </div>;
};

export { SidebarHeader };
