import type { ImageSource } from "./use-image-source";
import { MediaDialog } from "./media-dialog";
import React from "react";
import { useImageSource } from "./use-image-source";

const ImagePreview = ({ name, ...source }: ImageSource & { readonly name: string }): React.ReactNode => {
  const { anchor, loadError, unavailable, url } = useImageSource(source);
  const [expanded, setExpanded] = React.useState(false);
  const open = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setExpanded(true);
  }, []);
  const close = React.useCallback(() => { setExpanded(false); }, []);
  return <span className="image-preview" ref={anchor}>
    {loadError && <span className="image-fallback">{`${name} — ${loadError}`}</span>}
    {!loadError && url === "" && <span className="image-fallback">{name}</span>}
    {!loadError && url !== "" && <button className="image-thumbnail" type="button" onClick={open} aria-label={`Enlarge ${name}`}>
      <img alt={name} src={url} onError={unavailable} />
    </button>}
    {expanded && <MediaDialog name={name} close={close}><img alt={name} src={url} /></MediaDialog>}
  </span>;
};

export { ImagePreview };
