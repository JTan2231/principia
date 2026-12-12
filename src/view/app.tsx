import { chatCommands, useChatConfirmation } from "./chat-commands";
import type { AppBridge } from "#src/shared/rpc";
import { ChatSidebar } from "./chat-sidebar";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { WorkspaceDialogs } from "./workspace-dialogs";
import { WorkspaceMain } from "./workspace-main";
import { useAccount } from "#devices/view";
import { useChatWorkspace } from "./use-chat-workspace";
import { useProjectConfiguration } from "./use-project-configuration";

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
  const configuration = useProjectConfiguration();
  const [instructionProjectId, setInstructionProjectId] = React.useState("");
  const closeProjectInstructions = React.useCallback(() => { setInstructionProjectId(""); }, []);
  const account = useAccount(workspace.connection);
  const commands = chatCommands({ ...workspace, connection: account }, dialog);
  const statusText = accountStatus(account);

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
      />
      <WorkspaceMain
        addProjectFolder={commands.addProjectFolder}
        openProjectInstructions={setInstructionProjectId}
        openProjectConfiguration={configuration.open}
        workspace={workspace}
        openConfirmation={dialog.openConfirmation}
        accountAction={commands.accountAction}
        statusText={statusText}
      />
      <WorkspaceDialogs
        workspace={workspace}
        dialog={dialog}
        commands={commands}
        instructionProjectId={instructionProjectId}
        closeProjectInstructions={closeProjectInstructions}
        configuration={configuration}
      />
    </div></ImageBridge>
  );
};

export { App };
