import { Icon } from "./icon";
import React from "react";

const AppDialog = ({ title, children, onCancel, busy }: {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly onCancel: () => void;
  readonly busy: boolean;
}) : React.ReactNode  => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const element = dialog.current;
    if (element) { element.showModal(); }
    element?.querySelector<HTMLElement>("#dialog-value")?.focus();
  }, []);
  return <dialog className="confirm-dialog" ref={dialog} aria-labelledby="dialog-title"
    onCancel={event => {
      event.preventDefault();
      if (!busy) {onCancel();}
    }}>
    <div className="dialog-header">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onCancel}>
        <Icon name="close" />
      </button>
    </div>
    {children}
  </dialog>;
};

export { AppDialog };
