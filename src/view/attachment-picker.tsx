import { Icon } from "./icon";
import React from "react";
import { labels } from "./labels";

const AttachmentPicker = ({ attach, disabled, local }: {
  readonly attach: () => void;
  readonly disabled: boolean;
  readonly local: boolean;
}): React.ReactNode => {
  const pick = React.useCallback(() => { attach(); }, [attach]);
  let title = "Attach files";
  if (!local) { title = labels.remoteAttachments; }
  return <button type="button" className="icon-button attach-button" aria-label="Attach files" title={title}
    onClick={pick} disabled={disabled || !local}>
    <Icon name="plus" size={20} />
  </button>;
};

export { AttachmentPicker };
