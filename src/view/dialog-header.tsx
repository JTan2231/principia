import { Icon } from "./icon";
import React from "react";

const DialogHeader = ({ title, busy, onCancel }: { readonly title: string; readonly busy: boolean; readonly onCancel: () => void }): React.ReactNode => {
  const iconButton = <button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onCancel}>
    <Icon name="close" />
  </button>;
  return <div className="dialog-header">
    <h2 id="dialog-title">{title}</h2>
    {iconButton}
  </div>;
};

export { DialogHeader };
