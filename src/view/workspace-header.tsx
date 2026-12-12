import { HeaderMain } from "./header-main";
import type { HeaderProps } from "./workspace-header-types";
import { Location } from "#devices/view";
import { ProjectPicker } from "./project-picker";
import type { ProjectPickerActions } from "./project-actions";
import type React from "react";
import { WorkspaceSettings } from "./workspace-settings";

const WorkspaceHeader = ({
  workspace, openConfirmation, addProjectFolder, openProjectInstructions, openProjectConfiguration,
}: HeaderProps & ProjectPickerActions): React.ReactNode => {
  const { connection, conversation, feeds } = workspace;
  const { canCompose, isNewChat, showComposer } = conversation;
  const shouldSignIn = !canCompose && connection.ready && !connection.signedIn;
  const showSettings = showComposer && !shouldSignIn && (Boolean(feeds.projectId) || isNewChat);
  return <header className="workspace-header">
    <HeaderMain workspace={workspace} openConfirmation={openConfirmation} />
    {!isNewChat && <Location workspace={workspace} />}
    {(isNewChat || showSettings) && <div className="chat-settings">
      {isNewChat && <ProjectPicker workspace={workspace} addProjectFolder={addProjectFolder}
        openProjectInstructions={openProjectInstructions} openProjectConfiguration={openProjectConfiguration} />}
      {showSettings && <WorkspaceSettings workspace={workspace} />}
    </div>}
  </header>;
};

export { WorkspaceHeader };
