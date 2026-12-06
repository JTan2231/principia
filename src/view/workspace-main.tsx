import { ChatComposer } from "./chat-composer";
import { ChatTranscript } from "./chat-transcript";
import type { HeaderProps } from "./workspace-header-types";
import React from "react";
import { SavedAshtrayDraft } from "./saved-ashtray-draft";
import { Welcome } from "./welcome";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceNotices } from "./workspace-notices";

const WorkspaceMain = ({
  workspace,
  openConfirmation,
  accountAction,
  statusText,
}: HeaderProps & { readonly accountAction: () => void; readonly statusText: string }): React.ReactNode => {
  const { ashtrayDraft, isNewChat } = workspace.conversation;
  let stageClass = "chat-stage";
  if (isNewChat) {
    stageClass += " start-stage";
  }
  if (ashtrayDraft) {
    stageClass = "chat-stage ashtray-stage";
  }
  const stage = (
    <div className={stageClass}>
      <SavedAshtrayDraft workspace={workspace} />
      <Welcome workspace={workspace} />
      <ChatTranscript workspace={workspace} openConfirmation={openConfirmation} />
      <ChatComposer workspace={workspace} accountAction={accountAction} statusText={statusText} />
    </div>
  );
  return (
    <main className="workspace">
      <WorkspaceHeader workspace={workspace} openConfirmation={openConfirmation} />
      <WorkspaceNotices workspace={workspace} />
      {stage}
    </main>
  );
};

export { WorkspaceMain };
