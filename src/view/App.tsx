import type { AppBridge } from "../shared/rpc";
import { SavedAshtrayDraft } from "./AshtrayChat";
import { ChatComposer } from "./ChatComposer";
import { ConfirmationDialog, GuidelinesDialog } from "./ChatDialogs";
import { ChatSidebar } from "./ChatSidebar";
import { ChatTranscript } from "./ChatTranscript";
import { Icon } from "./Icon";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceNotices } from "./WorkspaceNotices";
import { chatCommands, useChatConfirmation } from "./chat-commands";
import { useChatWorkspace } from "./use-chat-workspace";
import type { ChatWorkspace } from "./use-chat-workspace";
import { useGuidelinesDialog } from "./use-workspace-actions";

function Welcome({ workspace }: { workspace: ChatWorkspace }) {
  const { isAshtray, isNewChat, isArchiveLanding } = workspace.conversation;
  if (isNewChat) {
    return <section className="welcome" aria-labelledby="welcome-title">
      <span className="welcome-mark"><Icon name={isAshtray ? "matrix" : "brand"} size={32} /></span>
      <h1 id="welcome-title">{isAshtray ? "Draft system changes" : "Start a conversation"}</h1>
    </section>;
  }
  if (isArchiveLanding) {
    return <section className="welcome" aria-labelledby="archive-title">
      <span className="welcome-mark"><Icon name="archive" size={30} /></span>
      <h1 id="archive-title">Archived chats</h1>
      <p>{workspace.feeds.chats.length > 0 ? "Select a chat from history." : "Archived chats appear here."}</p>
    </section>;
  }
  return null;
}

function accountStatus({ appState, online, signedIn, signingIn }: ChatWorkspace["connection"]) {
  if (appState.connection === "connecting") return "Connecting";
  if (!online) return "Reconnect";
  if (signedIn) return "Connected";
  return signingIn ? "Cancel sign-in" : "Sign in with ChatGPT";
}

export default function App({ bridge }: { bridge: AppBridge }) {
  const workspace = useChatWorkspace(bridge);
  const { connection, actions, navigation, feeds, conversation } = workspace;
  const { ashtrayDraft, isNewChat, isArchiveLanding, anyGenerating, ci } = conversation;
  const { busy, dialogError } = actions;
  const dialog = useChatConfirmation(workspace);
  const guidelines = useGuidelinesDialog();
  const commands = chatCommands(workspace, dialog);
  const statusText = accountStatus(connection);

  return <div className="app-shell">
    <ChatSidebar connection={connection} navigation={navigation} feeds={feeds} ciAttention={ci.attention}
      busy={busy} anyGenerating={anyGenerating} statusText={statusText} accountAction={commands.accountAction}
      addProjectFolder={commands.addProjectFolder} openGuidelines={guidelines.openGuidelines} />
    <main className="workspace">
      <WorkspaceHeader workspace={workspace} openConfirmation={dialog.openConfirmation} toggleArchive={commands.toggleArchive} />
      <WorkspaceNotices workspace={workspace} />
      <div className={`chat-stage${ashtrayDraft ? " ashtray-stage" : isNewChat || isArchiveLanding ? " start-stage" : ""}`}>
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
}
