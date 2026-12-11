import { Icon } from "./icon";
import React from "react";
import { isDefined } from "#src/shared/optional";

const DialogHeader = ({ title, titleId = "dialog-title", description, busy, onCancel }: {
  readonly title: string;
  readonly titleId?: string;
  readonly description?: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
}): React.ReactNode => {
  const iconButton = <button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onCancel}>
    <Icon name="close" />
  </button>;
  const heading = <h2 id={titleId}>{title}</h2>;
  const describing = isDefined(description);
  return <div className="dialog-header">
    {describing && <div>{heading}<p id={`${titleId}-description`}>{description}</p></div>}
    {!describing && heading}
    {iconButton}
  </div>;
};

export { DialogHeader };
