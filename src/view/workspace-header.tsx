import { HeaderMain } from "./header-main";
import type { HeaderProps } from "./workspace-header-types";
import type React from "react";
import { WorkspaceSettings } from "./workspace-settings";

const WorkspaceHeader = ({ workspace, openConfirmation, toggleArchive }: HeaderProps) : React.ReactNode  => {
  const { connection, conversation, feeds } = workspace;
const { canCompose, isNewChat, showComposer } = conversation;
const shouldSignIn = !canCompose && connection.ready && !connection.signedIn;
const showSettings = showComposer && !shouldSignIn && (Boolean(feeds.projectId) || isNewChat || canCompose);
  return <header className="workspace-header">
    <HeaderMain workspace={workspace} openConfirmation={openConfirmation} toggleArchive={toggleArchive} />
    {showSettings && <WorkspaceSettings workspace={workspace} />}
  </header>;
};

export { WorkspaceHeader };
