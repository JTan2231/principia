import type { chatCommands, useChatConfirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ConfirmationDialog } from "./chat-dialogs";
import { GuidelinesDialog } from "./guidelines-dialog";
import React from "react";
import { TeleteEditors } from "./telete-editors";
import type { useGuidelinesDialog } from "./use-workspace-actions";
import type { useTeleteEditors } from "./use-telete-editors";

const WorkspaceDialogs = ({
  workspace,
  dialog,
  commands,
  guidelines,
  telete,
}: {
  readonly workspace: ChatWorkspace;
  readonly dialog: ReturnType<typeof useChatConfirmation>;
  readonly commands: ReturnType<typeof chatCommands>;
  readonly guidelines: ReturnType<typeof useGuidelinesDialog>;
  readonly telete: ReturnType<typeof useTeleteEditors>;
}): React.ReactNode => {
  const {
    bridge,
    conversation: { ci },
  } = workspace;
  return (
    <>
      <TeleteEditors
        folders={workspace.feeds.folders}
        bridge={bridge}
        state={telete}
        refreshPreview={ci.refreshPreview}
      />
      <GuidelinesDialog bridge={bridge} guidelines={guidelines} />
      <ConfirmationDialog
        dialog={dialog}
        busy={workspace.actions.busy}
        dialogError={workspace.actions.dialogError}
        hasAshtrayDraft={Boolean(workspace.conversation.ashtrayDraft)}
        submitConfirmation={commands.submitConfirmation}
      />
    </>
  );
};

export { WorkspaceDialogs };
