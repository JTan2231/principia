import { maxVideoBytes, videoChunkBytes, videoExtensions, videoTypes } from "#src/shared/image-limits";
import type { DeepReadonly } from "#src/shared/readonly";
import nodePath from "node:path";

interface VideoSource {
  readonly name: string;
  readonly mime: string;
  readonly size: number;
}

interface VideoFile extends VideoSource {
  readonly id: string;
  readonly path: string;
  readonly managed: boolean;
  readonly identity?: string;
}

const skipDot = 1;
const videoMimeForPath = (path: string): string | undefined => videoExtensions.get(nodePath.extname(path).slice(skipDot).toLowerCase());

const videoExtension = ({ name, mime }: VideoSource): string => {
  if (typeof videoMimeForPath(name) === "string") { return nodePath.extname(name); }
  for (const [extension, type] of videoExtensions) {
    if (mime === type) { return `.${extension}`; }
  }
  throw new Error("Choose an MP4, MOV, M4V, or WebM video.");
};

const bytesPerGroup = 3;
const charactersPerGroup = 4;
const maxChunkLength = Math.ceil(videoChunkBytes / bytesPerGroup) * charactersPerGroup;
const boxTypeOffset = 4;
const boxTypeEnd = 8;
const minHeaderLength = 12;
const webmHeader = Buffer.from("1a45dfa3", "hex");
const webmDocumentType = Buffer.from("4282847765626d", "hex");

const videoSource = ({ name, mime, size }: VideoSource): VideoSource => {
  if (typeof name !== "string" || !videoTypes.includes(mime)) {
    throw new Error("Choose an MP4, MOV, M4V, or WebM video.");
  }
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxVideoBytes) {
    throw new Error("Choose a video up to 100 MiB.");
  }
  return { mime, name: nodePath.basename(name) || "Video", size };
};

const videoChunk = (base64: string): Buffer => {
  if (typeof base64 !== "string" || !base64 || base64.length > maxChunkLength) {
    throw new Error("The video data is invalid or too large.");
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > videoChunkBytes || bytes.toString("base64") !== base64) {
    throw new Error("The video data is invalid or too large.");
  }
  return bytes;
};

// Check the declared container independently of local playback support.
const verifyContainer = (header: DeepReadonly<Buffer>, mime: string): void => {
  const box = header.toString("latin1", boxTypeOffset, boxTypeEnd);
  const quickTime = mime === "video/quicktime" && ["moov", "mdat", "wide", "free"].includes(box);
  let matches = box === "ftyp" || quickTime;
  if (mime === "video/webm") {
    matches = header.subarray(0, webmHeader.length).equals(webmHeader) && header.includes(webmDocumentType);
  }
  if (header.length < minHeaderLength || !matches) {
    throw new Error("The video format does not match the file. Choose an MP4, MOV, M4V, or WebM video.");
  }
};

export { type VideoFile, type VideoSource, verifyContainer, videoChunk, videoExtension, videoMimeForPath, videoSource };
