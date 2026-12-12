import { ImageBridge } from "./image-bridge";
import React from "react";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";

interface ImageSource { readonly id?: string; readonly threadId?: string; readonly path?: string; }

interface ImageState {
  readonly anchor: React.RefObject<HTMLSpanElement | null>;
  readonly url: string;
  readonly loadError: string;
  readonly unavailable: () => void;
}

const useImageSource = ({ id, path, threadId }: ImageSource): ImageState => {
  const bridge = React.useContext(ImageBridge);
  const anchor = React.useRef<HTMLSpanElement>(null);
  const [url, setUrl] = React.useState("");
  const [loadError, setLoadError] = React.useState("");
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
  const unavailable = React.useCallback(() => { setLoadError("The image could not be displayed."); }, []);
  return { anchor, loadError, unavailable, url };
};

export { type ImageSource, useImageSource };
