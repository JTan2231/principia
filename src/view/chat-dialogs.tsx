import type { ChatConfirmation, Confirmation } from "./chat-commands";
import { AppDialog } from "./app-dialog";
import { ConfirmationBody } from "./confirmation-body";
import { ConfirmationFooter } from "./confirmation-footer";
import React from "react";

interface ConfirmationLabelsResult {
  readonly actionLabel: string;
  readonly dialogTitle: string;
}

const confirmationLabels = (confirmation: Confirmation): ConfirmationLabelsResult => {
  if (confirmation.type === "branch" && confirmation.regenerate === true) {
    return { actionLabel: "Regenerate", dialogTitle: "Regenerate in a new chat" };
  }
  return {
    branch: { actionLabel: "Send in new chat", dialogTitle: "Edit in a new chat" },
    delete: { actionLabel: "Delete chat", dialogTitle: "Permanently delete chat?" },
    logout: { actionLabel: "Sign out", dialogTitle: "Sign out of Codex?" },
    rename: { actionLabel: "Save name", dialogTitle: "Rename chat" },
    revert: { actionLabel: "Remove turns", dialogTitle: "Remove turns?" },
  }[confirmation.type];
};

const ConfirmationDialog = ({ dialog, busy, dialogError, hasAshtrayDraft, submitConfirmation }: {
  readonly dialog: ChatConfirmation;
  readonly busy: boolean;
  readonly dialogError: string | null;
  readonly hasAshtrayDraft: boolean;
  readonly submitConfirmation: (event: React.SubmitEvent<HTMLFormElement>) => void;
}): React.ReactNode => {
  const { confirmation, closeConfirmation, dialogValue } = dialog;
  if (!confirmation) { return false; }
  const { dialogTitle, actionLabel } = confirmationLabels(confirmation);
  const formContent = <form onSubmit={submitConfirmation}>
    <ConfirmationBody dialog={dialog} busy={busy} dialogError={dialogError} hasAshtrayDraft={hasAshtrayDraft} />
    <ConfirmationFooter confirmation={confirmation} closeConfirmation={closeConfirmation} dialogValue={dialogValue} busy={busy} actionLabel={actionLabel} />
  </form>;
  return <AppDialog title={dialogTitle} onCancel={closeConfirmation} busy={busy}>
    {formContent}
  </AppDialog>;
};

export { ConfirmationDialog };
