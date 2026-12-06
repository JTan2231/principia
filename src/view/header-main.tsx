import { ChatActionButtons } from "./chat-action-buttons";
import type { HeaderProps } from "./workspace-header-types";
import { Icon } from "./icon";
import React from "react";
import { WorkspaceHeading } from "./workspace-heading";

const HeaderMain = ({ workspace, openConfirmation }: HeaderProps): React.ReactNode => {
  const { navigation: { sidebarOpen, setSidebarOpen } } = workspace;
  const handleShowHistory = React.useCallback(() => { setSidebarOpen(value => !value); }, [setSidebarOpen]);
  const iconButton = <button type="button" className="icon-button sidebar-toggle" aria-label="Show history"
    aria-expanded={sidebarOpen} onClick={handleShowHistory}>
    <Icon name="sidebar" />
  </button>;
  return <div className="workspace-header-main">
    {iconButton}
    <WorkspaceHeading workspace={workspace} />
    <ChatActionButtons workspace={workspace} openConfirmation={openConfirmation} />
  </div>;
};

export { HeaderMain };
