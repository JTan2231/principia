import type { ChatImage, ChatVideo } from "#src/shared/rpc";
import { FrameSheet } from "./frame-sheet";
import { Icon } from "./icon";
import { MediaDialog } from "./media-dialog";
import React from "react";
import { VideoPlayer } from "./video-player";
import { labels } from "./labels";
import { useImageSource } from "./use-image-source";
import { videoTime } from "./video-frames";

type VideoView = "closed" | "player" | "frames" | "unavailable";

const VideoPreview = ({ image, video }: { readonly image: ChatImage; readonly video: ChatVideo }): React.ReactNode => {
  const { anchor, loadError, unavailable, url } = useImageSource({ id: video.posterId });
  const [view, setView] = React.useState<VideoView>("closed");
  const play = React.useCallback(() => { setView("player"); }, []);
  const frames = React.useCallback(() => { setView("frames"); }, []);
  const fallback = React.useCallback(() => { setView("unavailable"); }, []);
  const close = React.useCallback(() => { setView("closed"); }, []);
  const duration = videoTime(video.duration);
  return <span ref={anchor} className="video-preview">
    <button type="button" className="video-play" aria-label={`Play ${image.name} · ${duration}`} onClick={play}>
      {!loadError && url && <img alt="" src={url} onError={unavailable} />}
      <Icon name="play" size={24} />
      <span>{duration}</span>
    </button>
    <span className="video-details">
      <span title={image.name}>{image.name}</span>
      <button className="text-button" type="button" aria-label={`View frames from ${image.name}`} onClick={frames}>{labels.videoFrames}</button>
    </span>
    {view !== "closed" && <MediaDialog name={image.name} close={close}>
      {view === "player" && <VideoPlayer video={video} name={image.name} unavailable={fallback} />}
      {view === "unavailable" && <p role="alert">{labels.videoUnavailable}</p>}
      {view !== "player" && <FrameSheet id={image.id} name={image.name} />}
    </MediaDialog>}
  </span>;
};

export { VideoPreview };
