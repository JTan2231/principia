import { DialogHeader } from "./dialog-header";
import React from "react";

const AppDialog = ({ title, children, onCancel, busy }: {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly onCancel: () => void;
  readonly busy: boolean;
}): React.ReactNode => {
  const handleOnCancel = React.useCallback((event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!busy) { onCancel(); }
  }, [busy, onCancel]);

  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const element = dialog.current;
    if (element) { element.showModal(); }
    element?.querySelector<HTMLElement>("#dialog-value")?.focus();
  }, []);
  return <dialog className="confirm-dialog" ref={dialog} aria-labelledby="dialog-title"
    onCancel={handleOnCancel}>
    <DialogHeader title={title} busy={busy} onCancel={onCancel} />
    {children}
  </dialog>;
};

export { AppDialog };
