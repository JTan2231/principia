import type { AppBridge, ChatVideo } from "#src/shared/rpc";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { hasText } from "#src/shared/text";
import { loadVideo } from "./video-source";

interface Poster {
  readonly url?: string;
  readonly duration?: number;
}
const posterSize = 224;
const minimumPixels = 1;
const decoderTimeout = 10_000;
const posterLimit = 48;
const posters = new Map<string, Poster>();
let pending = Promise.resolve();

// Keep at most one full video in the preview queue. Only the small poster stays in memory.
const queue = async (load: () => Promise<void>): Promise<void> => {
  const previous = pending;
  const run = async (): Promise<void> => {
    await previous;
    try { await load(); } catch {
      // Playback and file delivery do not depend on the poster.
    }
  };
  pending = run();
  return pending;
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Canvas requires the video element as the image source.
const thumbnail = (video: HTMLVideoElement): Poster => {
  const { duration, videoWidth, videoHeight } = video;
  const scale = posterSize / Math.max(videoWidth, videoHeight, minimumPixels);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(videoWidth * scale);
  canvas.height = Math.round(videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context || !canvas.width || !canvas.height) { return { duration }; }
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return { duration, url: canvas.toDataURL("image/jpeg") };
};

// oxlint-disable-next-line promise/avoid-new -- WebKit signals decoder readiness and failure with events.
const decodePoster = async (source: string): Promise<Poster> => new Promise((resolve) => {
  const video = document.createElement("video");
  const listeners = new AbortController();
  const finish = (): void => {
    listeners.abort();
    try {
      resolve(thumbnail(video));
    } catch { resolve({ duration: video.duration }); }
    video.removeAttribute("src");
    video.load();
  };
  const timeout = globalThis.setTimeout(finish, decoderTimeout);
  listeners.signal.addEventListener("abort", () => { globalThis.clearTimeout(timeout); }, { once: true });
  video.addEventListener("loadeddata", finish, { signal: listeners.signal });
  video.addEventListener("error", finish, { signal: listeners.signal });
  video.muted = true;
  video.preload = "auto";
  video.src = source;
});

const remember = (id: string, poster: Poster): Poster => {
  if (posters.size >= posterLimit) { posters.delete(posters.keys().next().value ?? ""); }
  posters.set(id, poster);
  return poster;
};

const videoPoster = async (read: AppBridge["readVideo"], video: ChatVideo, active: () => boolean): Promise<Poster> => {
  const cached = posters.get(video.id);
  if (cached) { return cached; }
  const source = URL.createObjectURL(await loadVideo(read, video, active));
  try {
    return remember(video.id, await decodePoster(source));
  } finally {
    URL.revokeObjectURL(source);
  }
};

const posterFor = async (
  bridge: Pick<AppBridge, "readImage" | "readVideo">, video: ChatVideo, active: () => boolean,
): Promise<Poster> => {
  if (hasText(video.posterId)) { return { duration: video.duration, url: await bridge.readImage({ id: video.posterId }) }; }
  return videoPoster(bridge.readVideo, video, active);
};

const useVideoPoster = ({ id, posterId, mime, size, duration }: ChatVideo): Poster & {
  readonly anchor: React.RefObject<HTMLSpanElement | null>;
} => {
  const bridge = React.useContext(ImageBridge);
  const anchor = React.useRef<HTMLSpanElement>(null);
  const [poster, setPoster] = React.useState<Poster>({ duration });
  React.useEffect(() => {
    const element = anchor.current;
    let active = true;
    const isActive = (): boolean => active;
    const cancel = (): void => { active = false; };
    if (!element || bridge === false) { return cancel; }
    const load = async (): Promise<void> => {
      if (!isActive()) { return; }
      const preview = await posterFor(bridge, { duration, id, mime, posterId, size }, isActive);
      if (active) { setPoster(preview); }
    };
    const observer = new IntersectionObserver((entries: readonly Readonly<Pick<IntersectionObserverEntry, "isIntersecting">>[]) => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); void queue(load); }
    });
    observer.observe(element);
    return (): void => { cancel(); observer.disconnect(); };
  }, [bridge, duration, id, mime, posterId, size]);
  return { ...poster, anchor };
};

export { useVideoPoster };
