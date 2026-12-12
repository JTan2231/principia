import { ChatComposer } from "./chat-composer";
import { ChatTranscript } from "./chat-transcript";
import type { HeaderProps } from "./workspace-header-types";
import type { ProjectPickerActions } from "./project-actions";
import React from "react";
import { SavedAshtrayRecord } from "./saved-ashtray-record";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceNotices } from "./workspace-notices";
import { useDraftSidebarLayout } from "./use-sidebar-layout";

const noTab = -1;

type ChatMainProps = HeaderProps & ProjectPickerActions & { readonly accountAction: () => void; readonly statusText: string; };

const ChatMain = ({
  workspace,
  addProjectFolder,
  openProjectInstructions,
  openProjectConfiguration,
  openConfirmation,
  accountAction,
  statusText,
}: ChatMainProps): React.ReactNode => {
  const { ashtrayObservation, hasSavedAshtray, isNewChat } = workspace.conversation;
  const visible = workspace.navigation.surface === "chat";
  const showingDraft = hasSavedAshtray && !ashtrayObservation;
  const { resize, stage: stageRef } = useDraftSidebarLayout(hasSavedAshtray, showingDraft);
  let stageClass = "chat-stage";
  if (isNewChat) {
    stageClass += " start-stage";
  }
  if (hasSavedAshtray) {
    stageClass = "chat-stage ashtray-stage";
  }
  return (
    <main className="workspace" id="chat-workspace" tabIndex={noTab}
      aria-labelledby="chat-workspace-title" hidden={!visible}>
      {visible && <WorkspaceHeader workspace={workspace} openConfirmation={openConfirmation} addProjectFolder={addProjectFolder}
        openProjectInstructions={openProjectInstructions} openProjectConfiguration={openProjectConfiguration} />}
      {visible && <WorkspaceNotices workspace={workspace} />}
      <div className={stageClass} data-draft={showingDraft} data-orientation={resize.orientation} ref={stageRef}>
        <SavedAshtrayRecord workspace={workspace} />
        <ChatTranscript workspace={workspace} openConfirmation={openConfirmation} resize={resize} />
        {visible && <ChatComposer workspace={workspace} accountAction={accountAction} statusText={statusText} />}
      </div>
    </main>
  );
};

export { ChatMain, type ChatMainProps };
