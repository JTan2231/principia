import React from "react";
import { createPortal } from "react-dom";
import { labels } from "./labels";

const MediaDialog = ({ name, children, close }: { readonly name: string; readonly children: React.ReactNode; readonly close: () => void }): React.ReactNode => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => { dialog.current?.showModal(); }, []);
  const dismiss = React.useCallback(() => { dialog.current?.close(); }, []);
  return createPortal(<dialog ref={dialog} className="image-dialog" aria-label={name} onClose={close}>
    <div className="image-dialog-bar"><strong>{name}</strong><button className="secondary-button" type="button" onClick={dismiss}>{labels.close}</button></div>
    {children}
  </dialog>, document.body);
};

export { MediaDialog };
