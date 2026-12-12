import { labels, newChatTitles } from "./labels";
import { ChatTitle } from "./chat-title";
import { CopyButton } from "./copy-button";
import type { HeaderProps } from "./workspace-header-types";
import { Icon } from "./icon";
import React from "react";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";

const WorkspaceHeading = ({ workspace }: Pick<HeaderProps, "workspace">): React.ReactNode => {
  const { navigation: { selected }, conversation: { chatType, isAshtray }, feeds: { activeChat, listedChats } } = workspace;
  const path = selected && (activeChat?.path ?? listedChats.get(selected.id)?.path);
  let title = displayName(activeChat);
  if (!selected) {
    title = newChatTitles[chatType];
  }

  let iconName: "message" | "matrix" = "message";
  if (isAshtray) { iconName = "matrix"; }
  return <div className="workspace-heading">
    {selected && <Icon name={iconName} size={17} />}
    <span id="chat-workspace-title" title={title}>{selected && <ChatTitle chat={activeChat} />}{!selected && title}</span>
    {selected && hasText(path) && <CopyButton key={selected.id} icon="link" label={labels.copyChatFilePath}
      text={path} copyMessageText={workspace.bridge.copyMessageText} />}
  </div>;
};

export { WorkspaceHeading };
