import type { ChatConfirmation, Confirmation } from "./chat-commands";
import { AppDialog } from "./app-dialog";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

interface ConfirmationLabelsResult {
  readonly actionLabel: string;
  readonly dialogTitle: string;
}

const confirmationLabels = (confirmation: Confirmation | null)  : ConfirmationLabelsResult => {
  let dialogTitle = "";
if (confirmation) { dialogTitle = {
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate in a new chat" : "Edit in a new chat",
    delete: "Permanently delete chat?",
    logout: "Sign out of Codex?",
    rename: "Rename chat",
    revert: "Remove turns?",
  }[confirmation.type]; }
let actionLabel = "";
if (confirmation) { actionLabel = {
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate" : "Send in new chat",
    delete: "Delete chat",
    logout: "Sign out",
    rename: "Save name",
    revert: "Remove turns",
  }[confirmation.type]; }
  return { actionLabel, dialogTitle };
};

const ConfirmationDialog = ({ dialog, busy, dialogError, hasAshtrayDraft, submitConfirmation }: {
  readonly dialog: ChatConfirmation;
  readonly busy: boolean;
  readonly dialogError: string | null;
  readonly hasAshtrayDraft: boolean;
  readonly submitConfirmation: (event: React.SubmitEvent<HTMLFormElement>) => void;
}) : React.ReactNode  => {
  const { confirmation, dialogValue, closeConfirmation, setDialogValue } = dialog;
  if (!confirmation) {return null;}
  const { dialogTitle, actionLabel } = confirmationLabels(confirmation);
const textRequired = confirmation.type === "rename" || confirmation.type === "branch";
const destructive = confirmation.type === "delete" || confirmation.type === "revert";
  let buttonClass = "primary-button";
if (destructive) { buttonClass = "danger-button"; }
return <AppDialog title={dialogTitle} onCancel={closeConfirmation} busy={busy}>
    <form onSubmit={submitConfirmation}>
      <div className="dialog-body">
        {confirmation.type === "logout" && <p>{labels.signedOutNotice}</p>}
        {confirmation.type === "rename" && <>
          <label htmlFor="dialog-value">{labels.chatName}</label>
          <input id="dialog-value" type="text" value={dialogValue} maxLength={256}
            onFocus={event =>{  event.target.select(); }} onChange={event =>{  setDialogValue(event.target.value); }} disabled={busy} required />
        </>}
        {confirmation.type === "delete" && <p>{labels.deleteChatNotice}</p>}
        {confirmation.type === "delete" && hasAshtrayDraft && <p>{labels.savedDraftNotice}</p>}
        {confirmation.type === "revert" && <p>{labels.revertChatNotice}</p>}
        {confirmation.type === "branch" && <>
          <p>{labels.branchChatNotice}</p>
          {confirmation.regenerate !== true && <>
            <label htmlFor="dialog-value">{labels.message}</label>
            <textarea id="dialog-value" value={dialogValue} rows={5} maxLength={65_536}
              onChange={event =>{  setDialogValue(event.target.value); }} disabled={busy} required />
          </>}
        </>}
        {hasText(dialogError) && <p className="dialog-error" role="alert">{dialogError}</p>}
      </div>
      <div className="dialog-footer">
        <button type="button" className="secondary-button" disabled={busy} onClick={closeConfirmation}>{labels.cancel}</button>
        <button type="submit" className={buttonClass}
          disabled={busy || (textRequired && !dialogValue.trim())}>{busy ? "Please wait…" : actionLabel}</button>
      </div>
    </form>
  </AppDialog>;
};

export { ConfirmationDialog };
