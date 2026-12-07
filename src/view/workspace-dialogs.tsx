import type { chatCommands, useChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ConfirmationDialog } from "./chat-dialogs";
import { GuidelinesDialog } from "./guidelines-dialog";
import { ProjectInstructionsDialog } from "./project-instructions-dialog";
import React from "react";
import { TeleteEditors } from "./telete-editors";
import type { useGuidelinesDialog } from "./use-workspace-actions";
import type { useTeleteEditors } from "./use-telete-editors";

const WorkspaceDialogs = ({
  workspace,
  dialog,
  commands,
  guidelines,
  instructionProjectId,
  closeProjectInstructions,
  telete,
}: {
  readonly workspace: ChatWorkspace;
  readonly dialog: ReturnType<typeof useChatConfirmation>;
  readonly commands: ReturnType<typeof chatCommands>;
  readonly guidelines: ReturnType<typeof useGuidelinesDialog>;
  readonly instructionProjectId: string;
  readonly closeProjectInstructions: () => void;
  readonly telete: ReturnType<typeof useTeleteEditors>;
}): React.ReactNode => {
  const {
    bridge,
    conversation: { ci },
  } = workspace;
  const instructionProject = workspace.feeds.folders.find(folder => folder.id === instructionProjectId);
  return (
    <>
      <TeleteEditors
        folders={workspace.feeds.folders}
        bridge={bridge}
        state={telete}
        refreshPreview={ci.refreshPreview}
      />
      <GuidelinesDialog bridge={bridge} guidelines={guidelines} />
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
