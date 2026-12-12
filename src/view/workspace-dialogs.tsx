import type { chatCommands, useChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { CodexAccount } from "./use-codex-account";
import { ConfirmationDialog } from "./chat-dialogs";
import { ConnectionDialog } from "./connection-dialog";
import { ProjectConfigurationDialogs } from "./project-configuration-dialogs";
import { ProjectInstructionsDialog } from "./project-instructions-dialog";
import React from "react";
import type { useProjectConfiguration } from "./use-project-configuration";

const WorkspaceDialogs = ({
  workspace,
  dialog,
  commands,
  account,
  instructionProjectId,
  closeProjectInstructions,
  configuration,
}: {
  readonly workspace: ChatWorkspace;
  readonly dialog: ReturnType<typeof useChatConfirmation>;
  readonly commands: ReturnType<typeof chatCommands>;
  readonly account: CodexAccount;
  readonly instructionProjectId: string;
  readonly closeProjectInstructions: () => void;
  readonly configuration: ReturnType<typeof useProjectConfiguration>;
}): React.ReactNode => {
  const {
    bridge,
    conversation: { ci },
  } = workspace;
  const instructionProject = workspace.feeds.folders.find(folder => folder.id === instructionProjectId);
  return (
    <>
      {account.isOpen && <ConnectionDialog workspace={workspace} account={account} accountAction={commands.accountAction} />}
      <ProjectConfigurationDialogs
        folders={workspace.feeds.folders}
        bridge={bridge}
        state={configuration}
        refreshPreview={ci.refreshPreview}
      />
      {instructionProject && <ProjectInstructionsDialog key={instructionProject.id} bridge={bridge}
        folder={instructionProject} onClose={closeProjectInstructions} />}
      <ConfirmationDialog
        dialog={dialog}
        busy={workspace.actions.busy}
        dialogError={workspace.actions.dialogError}
        submitConfirmation={commands.submitConfirmation}
      />
    </>
  );
};

export { WorkspaceDialogs };
