import { ChatTitle } from "./chat-title";
import type { HeaderProps } from "./workspace-header-types";
import { Icon } from "./icon";
import React from "react";
import { displayName } from "./conversation";

const newChatTitles = {
  ashtray: "New Ashtray draft",
  "ashtray-observation": "New Ashtray observation",
  chat: "New chat",
} as const;

const WorkspaceHeading = ({ workspace }: Pick<HeaderProps, "workspace">): React.ReactNode => {
  const { navigation: { selected }, conversation: { chatType, isAshtray }, feeds: { activeChat } } = workspace;
  let title = displayName(activeChat);
  if (!selected) {
    title = newChatTitles[chatType];
  }

  let iconName: "message" | "matrix" = "message";
  if (isAshtray) { iconName = "matrix"; }
  return <div className="workspace-heading" id="chat-workspace-title">
    {selected && <Icon name={iconName} size={17} />}
    <span title={title}>{selected && <ChatTitle chat={activeChat} />}{!selected && title}</span>
  </div>;
};

export { WorkspaceHeading };
