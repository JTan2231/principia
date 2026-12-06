import { useEffect, useRef } from "react";
import type { ReactNode, SubmitEvent } from "react";
import AshtrayGuidelinesForm from "./AshtrayGuidelinesForm";
import { Icon } from "./Icon";
import type { ChatConfirmation, Confirmation } from "./chat-commands";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { useGuidelinesDialog } from "./use-workspace-actions";

function AppDialog({ title, children, onCancel, busy }: {
  title: string;
  children: ReactNode;
  onCancel: () => void;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>("#dialog-value")?.focus();
  }, []);
  return <dialog className="confirm-dialog" ref={dialog} aria-labelledby="dialog-title"
    onCancel={event => {
      event.preventDefault();
      if (!busy) onCancel();
    }}>
    <div className="dialog-header">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onCancel}>
        <Icon name="close" />
      </button>
    </div>
    {children}
  </dialog>;
}

function confirmationLabels(confirmation: Confirmation | null) {
  const dialogTitle = confirmation ? {
    logout: "Sign out of Codex?",
    rename: "Rename chat",
    delete: "Permanently delete chat?",
    revert: "Remove turns?",
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate in a new chat" : "Edit in a new chat",
  }[confirmation.type] : "";
  const actionLabel = confirmation ? {
    logout: "Sign out",
    rename: "Save name",
    delete: "Delete chat",
    revert: "Remove turns",
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate" : "Send in new chat",
  }[confirmation.type] : "";
  return { dialogTitle, actionLabel };
}

export function GuidelinesDialog({ bridge, guidelines }: {
  bridge: ChatWorkspace["bridge"];
  guidelines: ReturnType<typeof useGuidelinesDialog>;
}) {
  const { editingGuidelines, savingGuidelines, setSavingGuidelines, closeGuidelines } = guidelines;
  if (!editingGuidelines) return null;
  return <AppDialog title="Ashtray guidelines" onCancel={closeGuidelines} busy={savingGuidelines}>
    <AshtrayGuidelinesForm bridge={bridge} busy={savingGuidelines} onBusyChange={setSavingGuidelines}
      onClose={closeGuidelines} />
  </AppDialog>;
}

export function ConfirmationDialog({ dialog, busy, dialogError, hasAshtrayDraft, submitConfirmation }: {
  dialog: ChatConfirmation;
  busy: boolean;
  dialogError: string | null;
  hasAshtrayDraft: boolean;
  submitConfirmation: (event: SubmitEvent<HTMLFormElement>) => void;
}) {
  const { confirmation, dialogValue, closeConfirmation, setDialogValue } = dialog;
  if (!confirmation) return null;
  const { dialogTitle, actionLabel } = confirmationLabels(confirmation);
  const textRequired = confirmation.type === "rename" || confirmation.type === "branch";
  const destructive = confirmation.type === "delete" || confirmation.type === "revert";
  return <AppDialog title={dialogTitle} onCancel={closeConfirmation} busy={busy}>
    <form onSubmit={submitConfirmation}>
      <div className="dialog-body">
        {confirmation.type === "logout" && <p>You can still read saved chats. Sign in again to send messages.</p>}
        {confirmation.type === "rename" && <>
          <label htmlFor="dialog-value">Chat name</label>
          <input id="dialog-value" type="text" value={dialogValue} maxLength={256}
            onFocus={event => event.target.select()} onChange={event => setDialogValue(event.target.value)} disabled={busy} required />
        </>}
        {confirmation.type === "delete" && <p>This deletes the chat, its messages, and any subagent chats from local history.</p>}
        {confirmation.type === "delete" && hasAshtrayDraft && <p>The saved draft stays in Ashtray.</p>}
        {confirmation.type === "revert" && <p>This removes the selected turn and all later turns.</p>}
        {confirmation.type === "branch" && <>
          <p>The new chat starts with the messages before this turn. The original chat is kept.</p>
          {confirmation.regenerate !== true && <>
            <label htmlFor="dialog-value">Message</label>
            <textarea id="dialog-value" value={dialogValue} rows={5} maxLength={65_536}
              onChange={event => setDialogValue(event.target.value)} disabled={busy} required />
          </>}
        </>}
        {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
      </div>
      <div className="dialog-footer">
        <button type="button" className="secondary-button" disabled={busy} onClick={closeConfirmation}>Cancel</button>
        <button type="submit" className={destructive ? "danger-button" : "primary-button"}
          disabled={busy || (textRequired && !dialogValue.trim())}>{busy ? "Please wait…" : actionLabel}</button>
      </div>
    </form>
  </AppDialog>;
}
