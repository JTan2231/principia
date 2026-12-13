import type { ChatVideo } from "#src/shared/rpc";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { labels } from "./labels";
import { loadVideo } from "./video-source";

interface VideoPlayerProps {
  readonly video: ChatVideo;
  readonly name: string;
  readonly unavailable: () => void;
}

const VideoPlayer = ({ video, name, unavailable }: VideoPlayerProps): React.ReactNode => {
  const { id, mime, size } = video;
  const bridge = React.useContext(ImageBridge);
  const [url, setUrl] = React.useState("");
  React.useEffect(() => {
    let active = true;
    let source = "";
    const load = async (): Promise<void> => {
      if (bridge === false) { unavailable(); return; }
      try {
        const blob = await loadVideo(bridge.readVideo, { id, mime, size }, () => active);
        if (active) {
          source = URL.createObjectURL(blob);
          setUrl(source);
        }
      } catch { if (active) { unavailable(); } }
    };
    void load();
    return (): void => {
      active = false;
      if (source) { URL.revokeObjectURL(source); }
    };
  }, [bridge, id, mime, size, unavailable]);
  if (!url) { return <output>{labels.loadingVideo}</output>; }
  // oxlint-disable-next-line jsx-a11y/media-has-caption -- The original user file supplies any embedded captions through the native controls.
  return <video src={url} controls playsInline autoPlay aria-label={name} onError={unavailable} />;
};

export { VideoPlayer };
