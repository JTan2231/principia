import { ChatActionButtons } from "./chat-action-buttons";
import type { HeaderProps } from "./workspace-header-types";
import { ModelSettingsButton } from "./model-settings-button";
import React from "react";
import { SidebarToggle } from "./sidebar-toggle";
import { WorkspaceHeading } from "./workspace-heading";

const HeaderMain = ({ workspace, openConfirmation }: HeaderProps): React.ReactNode =>
  <div className="workspace-header-main">
    <SidebarToggle navigation={workspace.navigation} />
    <WorkspaceHeading workspace={workspace} />
    {workspace.conversation.showComposer && workspace.conversation.canCompose &&
      <ModelSettingsButton key={workspace.navigation.activeTabId} workspace={workspace} />}
    <ChatActionButtons workspace={workspace} openConfirmation={openConfirmation} />
  </div>;

export { HeaderMain };
