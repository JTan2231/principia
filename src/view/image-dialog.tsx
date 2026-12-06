import React from "react";
import { createPortal } from "react-dom";
import { labels } from "./labels";

const ImageDialog = ({ name, url, close }: { readonly name: string; readonly url: string; readonly close: () => void }): React.ReactNode => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => { dialog.current?.showModal(); }, []);
  const dismiss = React.useCallback(() => { dialog.current?.close(); }, []);
  return createPortal(<dialog ref={dialog} className="image-dialog" aria-label={name} onClose={close}>
    <div className="image-dialog-bar"><strong>{name}</strong><button className="secondary-button" type="button" onClick={dismiss}>{labels.close}</button></div>
    <img alt={name} src={url} />
  </dialog>, document.body);
};

export { ImageDialog };
