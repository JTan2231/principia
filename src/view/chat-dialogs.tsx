import type { ChatConfirmation, Confirmation } from "./chat-commands";
import { AppDialog } from "./app-dialog";
import { ConfirmationBody } from "./confirmation-body";
import { ConfirmationFooter } from "./confirmation-footer";
import React from "react";
import { labels } from "./labels";

interface ConfirmationLabelsResult {
  readonly actionLabel: string;
  readonly dialogTitle: string;
}

const confirmationLabels = (confirmation: Confirmation): ConfirmationLabelsResult => {
  if (confirmation.type === "branch" && confirmation.regenerate === true) {
    return { actionLabel: "Regenerate", dialogTitle: "Regenerate in a new chat" };
  }
  if (confirmation.type === "delete") {
    if (!confirmation.preview) { return { actionLabel: labels.checkForksAgain, dialogTitle: labels.deleteChat }; }
    if (confirmation.preview.forks.length > 0) {
      return { actionLabel: labels.deleteChatAndForks, dialogTitle: "Permanently delete chat and forks?" };
    }
    return { actionLabel: labels.deleteChat, dialogTitle: "Permanently delete chat?" };
  }
  return {
    branch: { actionLabel: "Send in new chat", dialogTitle: "Edit in a new chat" },
    logout: { actionLabel: "Sign out", dialogTitle: "Sign out of Codex?" },
    rename: { actionLabel: "Save name", dialogTitle: "Rename chat" },
    revert: { actionLabel: "Remove turns", dialogTitle: "Remove turns?" },
  }[confirmation.type];
};

const ConfirmationDialog = ({ dialog, busy, dialogError, submitConfirmation }: {
  readonly dialog: ChatConfirmation;
  readonly busy: boolean;
  readonly dialogError: string | null;
  readonly submitConfirmation: (event: React.SubmitEvent<HTMLFormElement>) => void;
}): React.ReactNode => {
  const { confirmation, closeConfirmation, dialogValue } = dialog;
  if (!confirmation) { return false; }
  const { dialogTitle, actionLabel } = confirmationLabels(confirmation);
  const formContent = <form onSubmit={submitConfirmation}>
    <ConfirmationBody dialog={dialog} busy={busy} dialogError={dialogError} />
    <ConfirmationFooter confirmation={confirmation} closeConfirmation={closeConfirmation} dialogValue={dialogValue} busy={busy} actionLabel={actionLabel} />
  </form>;
  return <AppDialog title={dialogTitle} onCancel={closeConfirmation} busy={busy}>
    {formContent}
  </AppDialog>;
};

export { ConfirmationDialog };
