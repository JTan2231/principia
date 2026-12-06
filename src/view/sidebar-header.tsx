import { Icon } from "./icon";
import React from "react";
import { SidebarBrand } from "./sidebar-brand";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const chatLabel = "Chat";
const teleteLabel = "Telete";

const SidebarHeader = ({ newChat, showSurface, surface }: Pick<SidebarProps["navigation"], "newChat" | "showSurface" | "surface">): React.ReactNode => {
  const handleNewChat = React.useCallback(() => { newChat(); }, [newChat]);
  const showChat = React.useCallback(() => { showSurface("chat"); }, [showSurface]);
  const showTelete = React.useCallback(() => { showSurface("telete"); }, [showSurface]);
  const newChatButton = <button className="new-chat-button" type="button" onClick={handleNewChat}>
    <Icon name="plus" size={19} />
    <span>{labels.newChat}</span>
  </button>;
  return <div className="sidebar-header">
    <SidebarBrand />
    <nav className="workspace-nav" aria-label="Workspace">
      <button type="button" aria-current={optionalAttribute(surface === "chat", "page")} onClick={showChat}>{chatLabel}</button>
      <button type="button" aria-current={optionalAttribute(surface === "telete", "page")} onClick={showTelete}>{teleteLabel}</button>
    </nav>
    {surface === "chat" && newChatButton}
  </div>;
};

export { SidebarHeader };
