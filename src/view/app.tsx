import { ConfirmationDialog } from "./chat-dialogs";
import { GuidelinesDialog } from "./guidelines-dialog";
import { chatCommands, useChatConfirmation } from "./chat-commands";
import type { AppBridge } from "#src/shared/rpc";
import { ChatComposer } from "./chat-composer";
import { ChatSidebar } from "./chat-sidebar";
import { ChatTranscript } from "./chat-transcript";
import type { ChatWorkspace } from "./use-chat-workspace";
import type React from "react";
import { SavedAshtrayDraft } from "./saved-ashtray-draft";
import { Welcome } from "./welcome";
import { WorkspaceHeader } from "./workspace-header";
import { WorkspaceNotices } from "./workspace-notices";
import { useChatWorkspace } from "./use-chat-workspace";
import { useGuidelinesDialog } from "./use-workspace-actions";

const accountStatus = ({ appState, online, signedIn, signingIn }: ChatWorkspace["connection"]) : "Connecting" | "Reconnect" | "Connected" | "Cancel sign-in" | "Sign in with ChatGPT" => {
  if (appState.connection === "connecting") return "Connecting";
  if (!online) return "Reconnect";
  if (signedIn) return "Connected";
  if (signingIn) { return "Cancel sign-in"; }
return "Sign in with ChatGPT";
};

const App = ({ bridge }: { readonly bridge: AppBridge }) : React.ReactNode  => {
  const workspace = useChatWorkspace(bridge);
  const { connection, actions, navigation, feeds, conversation } = workspace;
  const { ashtrayDraft, isNewChat, isArchiveLanding, anyGenerating, ci } = conversation;
  const { busy, dialogError } = actions;
  const dialog = useChatConfirmation(workspace);
  const guidelines = useGuidelinesDialog();
  const commands = chatCommands(workspace, dialog);
  const statusText = accountStatus(connection);

  let stageClass = "";
if (isNewChat || isArchiveLanding) { stageClass = " start-stage"; }
return <div className="app-shell">
    <ChatSidebar connection={connection} navigation={navigation} feeds={feeds} ciAttention={ci.attention}
      busy={busy} anyGenerating={anyGenerating} statusText={statusText} accountAction={commands.accountAction}
      addProjectFolder={commands.addProjectFolder} openGuidelines={guidelines.openGuidelines} />
    <main className="workspace">
      <WorkspaceHeader workspace={workspace} openConfirmation={dialog.openConfirmation} toggleArchive={commands.toggleArchive} />
      <WorkspaceNotices workspace={workspace} />
      <div className={`chat-stage${ashtrayDraft ? " ashtray-stage" : stageClass}`}>
        <SavedAshtrayDraft workspace={workspace} />
        <Welcome workspace={workspace} />
        <ChatTranscript workspace={workspace} openConfirmation={dialog.openConfirmation} />
        <ChatComposer workspace={workspace} accountAction={commands.accountAction} statusText={statusText} />
      </div>
    </main>
    <GuidelinesDialog bridge={bridge} guidelines={guidelines} />
    <ConfirmationDialog dialog={dialog} busy={busy} dialogError={dialogError}
      hasAshtrayDraft={Boolean(ashtrayDraft)} submitConfirmation={commands.submitConfirmation} />
  </div>;
};

export { App };
