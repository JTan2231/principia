import { chatCommands, useChatConfirmation } from "./chat-commands";
import type { AppBridge } from "#src/shared/rpc";
import { ChatSidebar } from "./chat-sidebar";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { WorkspaceDialogs } from "./workspace-dialogs";
import { WorkspaceMain } from "./workspace-main";
import { useChatWorkspace } from "./use-chat-workspace";
import { useCodexAccount } from "./use-codex-account";
import { useProjectConfiguration } from "./use-project-configuration";

const App = ({ bridge }: { readonly bridge: AppBridge }): React.ReactNode => {
  const workspace = useChatWorkspace(bridge);
  const { ci } = workspace.conversation;
  const dialog = useChatConfirmation(workspace);
  const configuration = useProjectConfiguration();
  const [instructionProjectId, setInstructionProjectId] = React.useState("");
  const closeProjectInstructions = React.useCallback(() => { setInstructionProjectId(""); }, []);
  const account = useCodexAccount(workspace.connection);
  const commands = chatCommands({ ...workspace, connection: account.connection }, dialog);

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
        account={account}
        deleteChat={commands.confirmDeleteChat}
      />
      <WorkspaceMain
        addProjectFolder={commands.addProjectFolder}
        openProjectInstructions={setInstructionProjectId}
        openProjectConfiguration={configuration.open}
        workspace={workspace}
        openConfirmation={dialog.openConfirmation}
        accountAction={commands.accountAction}
        statusText={account.action ?? account.status}
      />
      <WorkspaceDialogs
        workspace={workspace}
        dialog={dialog}
        commands={commands}
        account={account}
        instructionProjectId={instructionProjectId}
        closeProjectInstructions={closeProjectInstructions}
        configuration={configuration}
      />
    </div></ImageBridge>
  );
};

export { App };
