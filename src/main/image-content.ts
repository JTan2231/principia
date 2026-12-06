import { imageTypes, maxImagePixels } from "#src/shared/image-limits";
import { open, realpath, stat } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileHandle } from "node:fs/promises";
import { constants } from "node:fs";
import nodePath from "node:path";

// Leave room for base64 and the RPC envelope in a 32 MiB frame.
const maxDisplayBytes = 20_971_520;
const bytesPerGroup = 3;
const charactersPerGroup = 4;
const maxBase64Length = Math.ceil(maxDisplayBytes / bytesPerGroup) * charactersPerGroup;
const imageHeader = /^data:(?<mime>image\/(?:png|jpeg|webp|gif));base64,/iu;
const base64Payload = /^[a-zA-Z0-9+/]+={0,2}$/u;

const imageMime = async (bytes: DeepReadonly<Buffer>, declaredType?: string): Promise<string> => {
  const metadata = await new Bun.Image(bytes, { maxPixels: maxImagePixels }).metadata();
  const mime = `image/${metadata.format}`;
  if (!imageTypes.includes(mime) || (typeof declaredType === "string" && declaredType.toLowerCase() !== mime)) {
    throw new Error("Choose a PNG, JPEG, WebP, or GIF image.");
  }
  if (metadata.width <= 0 || metadata.height <= 0 || metadata.width * metadata.height > maxImagePixels) {
    throw new Error("Resize the image to 32 million pixels or fewer.");
  }
  return mime;
};

const dataUrl = async (bytes: DeepReadonly<Buffer>): Promise<string> =>
  `data:${await imageMime(bytes)};base64,${bytes.toString("base64")}`;

const imageBytes = (value: string): Buffer => {
  if (!value || value.length > maxBase64Length || !base64Payload.test(value)) {
    throw new Error("The image data is invalid or too large.");
  }
  return Buffer.from(value, "base64");
};

const unpackImage = (url: string): { bytes: Buffer; mime: string } => {
  const match = imageHeader.exec(url);
  if (!match?.groups) {
    throw new Error("Choose a PNG, JPEG, WebP, or GIF image.");
  }
  return { bytes: imageBytes(url.slice(match[0].length)), mime: match.groups.mime };
};

const containsFile = (root: string, file: string): boolean => {
  const relative = nodePath.relative(root, file);
  return Boolean(relative) && relative !== ".." && !relative.startsWith(`..${nodePath.sep}`) && !nodePath.isAbsolute(relative);
};

const scopedPath = async (root: string, path: string): Promise<string> => {
  if (!nodePath.isAbsolute(root) || await realpath(root) !== nodePath.normalize(root)) {
    throw new Error("The chat’s image folder is unavailable.");
  }
  const file = await realpath(nodePath.resolve(root, path));
  if (!containsFile(root, file)) {
    throw new Error("The image is outside this chat’s folder.");
  }
  return file;
};

const readPixels = async (handle: Readonly<Pick<FileHandle, "read">>, size: number): Promise<string> => {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- A regular-file read can return a partial buffer.
    const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
    if (bytesRead === 0) {
      throw new Error("The image changed while it was open.");
    }
    offset += bytesRead;
  }
  return dataUrl(bytes);
};

const readScopedImage = async (root: string, path: string): Promise<string> => {
  const file = await scopedPath(root, path);
  // oxlint-disable-next-line eslint/no-bitwise -- Read regular files without blocking on devices or following a replaced link.
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const [opened, current] = await Promise.all([handle.stat(), stat(file)]);
    if (opened.dev !== current.dev || opened.ino !== current.ino || !opened.isFile() || opened.size > maxDisplayBytes ||
        await realpath(file) !== file) {
      throw new Error("The image is unavailable or too large to display.");
    }
    return await readPixels(handle, opened.size);
  } finally {
    await handle.close();
  }
};

export { containsFile, dataUrl, imageBytes, imageMime, maxBase64Length, readScopedImage, unpackImage };
