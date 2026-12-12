import { imageTypes, maxChatImages, maxImageDataLength, maxVideoBytes, videoTypes } from "#src/shared/image-limits";
import type { ChatImage } from "#src/shared/rpc";

type AttachmentFile = Readonly<Pick<File, "name" | "type" | "size" | "slice">>;
const videoExtensions = new Map([
  ["mp4", "video/mp4"], ["mov", "video/quicktime"], ["m4v", "video/x-m4v"], ["webm", "video/webm"],
]);

const bytesPerGroup = 3;
const charactersPerGroup = 4;
const lastExtension = -1;

const videoMime = (file: AttachmentFile): string => {
  if (videoTypes.includes(file.type)) { return file.type; }
  if (file.type === "" || file.type === "application/octet-stream" || file.type === "video/m4v") {
    return videoExtensions.get(file.name.split(".").at(lastExtension)?.toLowerCase() ?? "") ?? "";
  }
  return "";
};

const checkEncodedLength = (length: number): void => {
  if (length > maxImageDataLength) {
    throw new Error("Choose fewer or smaller files. Encoded images and video frames can use up to 12 MiB per message.");
  }
};

const imageLength = (file: AttachmentFile): number => {
  if (!imageTypes.includes(file.type)) {
    throw new Error(`Choose a PNG, JPEG, WebP, GIF, MP4, MOV, M4V, or WebM file. Could not attach ${file.name}.`);
  }
  return `data:${file.type};base64,`.length + Math.ceil(file.size / bytesPerGroup) * charactersPerGroup;
};

const validateFiles = (images: readonly ChatImage[], files: readonly AttachmentFile[]): void => {
  if (images.length + files.length > maxChatImages) {
    throw new Error(`Attach at most ${String(maxChatImages)} files per message.`);
  }
  const empty = files.find(file => file.size === 0);
  if (empty) { throw new Error(`Choose a file with content. ${empty.name} is empty.`); }
  const videoBytes = images.reduce((total, image) => total + (image.video?.size ?? 0), 0) +
    files.filter(file => Boolean(videoMime(file))).reduce((total, file) => total + file.size, 0);
  if (videoBytes > maxVideoBytes) { throw new Error("Attach up to 100 MiB of video per message."); }
  const encodedLength = images.reduce((total, image) => total + (image.encodedLength ?? 0), 0) +
    files.filter(file => !videoMime(file)).reduce((total, file) => total + imageLength(file), 0);
  checkEncodedLength(encodedLength);
};

// oxlint-disable-next-line promise/avoid-new -- FileReader delivers the data URL through DOM events.
const dataUrlFor = async (file: AttachmentFile, start = 0, end = file.size): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  const fail = (): void => { reject(new Error(`Could not read ${file.name}.`)); };
  reader.addEventListener("load", () => {
    if (typeof reader.result === "string") { resolve(reader.result); }
    else { fail(); }
  }, { once: true });
  reader.addEventListener("error", fail, { once: true });
  reader.addEventListener("abort", fail, { once: true });
  reader.readAsDataURL(file.slice(start, end, file.type));
});

export { type AttachmentFile, dataUrlFor, validateFiles, videoMime };
