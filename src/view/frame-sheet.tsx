import type { ChatImage } from "#src/shared/rpc";
import type React from "react";
import { labels } from "./labels";
import { useImageSource } from "./use-image-source";

const FrameSheet = ({ id, name }: ChatImage): React.ReactNode => {
  const { anchor, loadError, unavailable, url } = useImageSource({ id });
  return <span ref={anchor} className="video-frames">
    {loadError && <span role="alert">{loadError}</span>}
    {!loadError && !url && <output>{labels.loadingFrames}</output>}
    {!loadError && url && <img alt={`Sampled frames from ${name}`} src={url} onError={unavailable} />}
  </span>;
};

export { FrameSheet };
