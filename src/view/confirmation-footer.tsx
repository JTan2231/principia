import type { Confirmation } from "./chat-commands";
import React from "react";
import { labels } from "./labels";

const ConfirmationFooter = ({
  confirmation,
  closeConfirmation,
  dialogValue,
  busy,
  actionLabel,
}: {
  readonly confirmation: Confirmation;
  readonly closeConfirmation: () => void;
  readonly dialogValue: string;
  readonly busy: boolean;
  readonly actionLabel: string;
}): React.ReactNode => {
  const textRequired = confirmation.type === "rename" || (confirmation.type === "branch" && (confirmation.images?.length ?? 0) === 0);
  let buttonClass = "primary-button";
  if ((confirmation.type === "delete" && confirmation.preview) || confirmation.type === "revert") {
    buttonClass = "danger-button";
  }
  let submitLabel = actionLabel;
  if (busy) {
    submitLabel = "Please wait…";
  }
  return (
    <div className="dialog-footer">
      <button type="button" className="secondary-button" disabled={busy} onClick={closeConfirmation}>
        {labels.cancel}
      </button>
      <button type="submit" className={buttonClass} disabled={busy || (textRequired && !dialogValue.trim())}>
        {submitLabel}
      </button>
    </div>
  );
};

export { ConfirmationFooter };
