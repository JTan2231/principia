import type { ChatImage, ChatVideo } from "#src/shared/rpc";
import { FrameSheet } from "./frame-sheet";
import { Icon } from "./icon";
import { MediaDialog } from "./media-dialog";
import React from "react";
import { VideoPlayer } from "./video-player";
import { labels } from "./labels";
import { useVideoPoster } from "./use-video-poster";

type VideoView = "closed" | "player" | "frames" | "unavailable";

const secondsPerMinute = 60;
const secondDigits = 2;
const millisecondDigits = 3;
const wholeSecond = 1;
const videoTime = (seconds?: number): string => {
  if (typeof seconds !== "number" || seconds <= 0 || !Number.isFinite(seconds)) { return ""; }
  if (seconds < wholeSecond) { return `${seconds.toFixed(millisecondDigits)} s`; }
  const minutes = Math.floor(seconds / secondsPerMinute);
  const part = String(Math.floor(seconds % secondsPerMinute)).padStart(secondDigits, "0");
  return `${String(minutes)}:${part}`;
};

const bytesPerKiB = 1024;
const bytesPerMiB = bytesPerKiB * bytesPerKiB;
const precision = 1;
const videoSize = (size: number): string => {
  if (size >= bytesPerMiB) { return `${(size / bytesPerMiB).toFixed(precision)} MiB`; }
  if (size >= bytesPerKiB) { return `${(size / bytesPerKiB).toFixed(precision)} KiB`; }
  return `${String(size)} B`;
};

const VideoPreview = ({ image, video }: { readonly image: ChatImage; readonly video: ChatVideo }): React.ReactNode => {
  const { anchor, duration, url } = useVideoPoster(video);
  const [view, setView] = React.useState<VideoView>("closed");
  const play = React.useCallback(() => { setView("player"); }, []);
  const frames = React.useCallback(() => { setView("frames"); }, []);
  const fallback = React.useCallback(() => { setView("unavailable"); }, []);
  const close = React.useCallback(() => { setView("closed"); }, []);
  const time = videoTime(duration);
  const legacy = video.file !== true;
  return <span ref={anchor} className="video-preview">
    <button type="button" className="video-play" aria-label={`Play ${image.name} ${time}`} onClick={play}>
      {Boolean(url) && <img alt="" src={url} />}
      <Icon name="play" size={24} />
      {time && <span>{time}</span>}
    </button>
    <span className="video-details">
      <span title={image.name}>{image.name}</span>
      <small>{videoSize(video.size)}</small>
      {legacy && <button className="text-button" type="button" aria-label={`View frames from ${image.name}`} onClick={frames}>{labels.videoFrames}</button>}
    </span>
    {view !== "closed" && <MediaDialog name={image.name} close={close}>
      {view === "player" && <VideoPlayer video={video} name={image.name} unavailable={fallback} />}
      {view === "unavailable" && <p role="alert">{labels.videoUnavailable}</p>}
      {legacy && view !== "player" && <FrameSheet id={image.id} name={image.name} />}
    </MediaDialog>}
  </span>;
};

export { VideoPreview };
