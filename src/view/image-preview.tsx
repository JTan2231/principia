import { ImageBridge } from "./image-bridge";
import { ImageDialog } from "./image-dialog";
import React from "react";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";

interface ImageSource { readonly name: string; readonly id?: string; readonly threadId?: string; readonly path?: string; }

const ImagePreview = ({ id, name, path, threadId }: ImageSource): React.ReactNode => {
  const bridge = React.useContext(ImageBridge);
  const anchor = React.useRef<HTMLSpanElement>(null);
  const [url, setUrl] = React.useState("");
  const [loadError, setLoadError] = React.useState("");
  const [expanded, setExpanded] = React.useState(false);
  React.useEffect(() => {
    const element = anchor.current;
    let active = true;
    const cancel = (): void => { active = false; };
    if (!element || bridge === false) { return cancel; }
    const load = async (): Promise<void> => {
      try {
        let result = "";
        if (hasText(id)) { result = await bridge.readImage({ id }); }
        else if (hasText(threadId) && hasText(path)) { result = await bridge.readMarkdownImage({ path, threadId }); }
        if (active) { setUrl(result); }
      } catch (error) { if (active) { setLoadError(messageFor(error)); } }
    };
    const observer = new IntersectionObserver((entries: readonly Readonly<Pick<IntersectionObserverEntry, "isIntersecting">>[]) => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); void load(); }
    }, { rootMargin: "200px" });
    observer.observe(element);
    return (): void => { cancel(); observer.disconnect(); };
  }, [bridge, id, path, threadId]);
  const open = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setExpanded(true);
  }, []);
  const close = React.useCallback(() => { setExpanded(false); }, []);
  const unavailable = React.useCallback(() => { setLoadError("The image could not be displayed."); }, []);
  return <span className="image-preview" ref={anchor}>
    {loadError && <span className="image-fallback">{`${name} — ${loadError}`}</span>}
    {!loadError && url === "" && <span className="image-fallback">{name}</span>}
    {!loadError && url !== "" && <button className="image-thumbnail" type="button" onClick={open} aria-label={`Enlarge ${name}`}>
      <img alt={name} src={url} onError={unavailable} />
    </button>}
    {expanded && <ImageDialog name={name} url={url} close={close} />}
  </span>;
};

export { ImagePreview };
