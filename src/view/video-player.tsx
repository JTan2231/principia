import type { AppBridge, ChatVideo } from "#src/shared/rpc";
import { ImageBridge } from "./image-bridge";
import React from "react";
import { labels } from "./labels";
import { videoChunkBytes } from "#src/shared/image-limits";

interface VideoPlayerProps {
  readonly video: ChatVideo;
  readonly name: string;
  readonly unavailable: () => void;
}

const decode = (data: string): Uint8Array<ArrayBuffer> => {
  if (typeof Uint8Array.fromBase64 === "function") { return Uint8Array.fromBase64(data); }
  return Uint8Array.from(globalThis.atob(data), character => character.codePointAt(0) ?? 0);
};

const loadVideo = async (
  read: AppBridge["readVideo"], { id, size, mime }: Pick<ChatVideo, "id" | "size" | "mime">, active: () => boolean,
): Promise<Blob> => {
  const chunks: BlobPart[] = [];
  for (let offset = 0; offset < size; offset += videoChunkBytes) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Bound the number of RPC chunks in memory and stop when the player closes.
    const data = await read({ id, offset });
    if (!active()) { throw new Error("The video player closed."); }
    const bytes = decode(data);
    if (bytes.length !== Math.min(size - offset, videoChunkBytes)) { throw new Error("The video is incomplete."); }
    chunks.push(bytes);
  }
  return new Blob(chunks, { type: mime });
};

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
