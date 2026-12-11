import { chatCommands, useChatConfirmation } from "./chat-commands";
import type { AppBridge } from "#src/shared/rpc";
import { ChatSidebar } from "./chat-sidebar";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { WorkspaceDialogs } from "./workspace-dialogs";
import { WorkspaceMain } from "./workspace-main";
import { useChatWorkspace } from "./use-chat-workspace";
import { useGuidelinesDialog } from "./use-workspace-actions";
import { useTeleteEditors } from "./use-telete-editors";

const accountStatus = ({
  appState,
  online,
  signedIn,
  signingIn,
}: ChatWorkspace["connection"]):
  | "Connecting"
  | "Reconnect"
  | "Connected"
  | "Cancel sign-in"
  | "Sign in with ChatGPT" => {
  if (appState.connection === "connecting") {
    return "Connecting";
  }
  if (!online) {
    return "Reconnect";
  }
  if (signedIn) {
    return "Connected";
  }
  if (signingIn) {
    return "Cancel sign-in";
  }
  return "Sign in with ChatGPT";
};

const App = ({ bridge }: { readonly bridge: AppBridge }): React.ReactNode => {
  const workspace = useChatWorkspace(bridge);
  const { ci } = workspace.conversation;
  const dialog = useChatConfirmation(workspace);
  const guidelines = useGuidelinesDialog();
  const telete = useTeleteEditors();
  const [instructionProjectId, setInstructionProjectId] = React.useState("");
  const closeProjectInstructions = React.useCallback(() => { setInstructionProjectId(""); }, []);
  const commands = chatCommands(workspace, dialog);
  const statusText = accountStatus(workspace.connection);

  return (
    <ImageBridge value={bridge}><div className="app-shell">
      <ChatSidebar
        bridge={bridge}
        runList={ci.runList}
        connection={workspace.connection}
        navigation={workspace.navigation}
        feeds={workspace.feeds}
        sendingThreads={workspace.delivery.sendingThreads}
        ciAttention={ci.attention}
        busy={workspace.actions.busy}
        anyGenerating={workspace.conversation.anyGenerating}
        statusText={statusText}
        accountAction={commands.accountAction}
        deleteChat={commands.confirmDeleteChat}
        openGuidelines={guidelines.openGuidelines}
      />
      <WorkspaceMain
        addProjectFolder={commands.addProjectFolder}
        openProjectInstructions={setInstructionProjectId}
        openTelete={telete.open}
        workspace={workspace}
        openConfirmation={dialog.openConfirmation}
        accountAction={commands.accountAction}
        statusText={statusText}
      />
      <WorkspaceDialogs
        workspace={workspace}
        dialog={dialog}
        commands={commands}
        guidelines={guidelines}
        instructionProjectId={instructionProjectId}
        closeProjectInstructions={closeProjectInstructions}
        telete={telete}
      />
    </div></ImageBridge>
  );
};

export { App };
