import { lstat, open } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Size } from "#framebook/core/model";
import { constants } from "node:fs";
import { pixelDimensions } from "#framebook/core/model";

const exists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") { return false; }
    throw error;
  }
};

const directory = async (path: string): Promise<void> => {
  const entry = await lstat(path);
  if (!entry.isDirectory()) { throw new Error(`Expected a package directory at ${path}.`); }
};

const readRegular = async (path: string): Promise<Buffer> => {
  // oxlint-disable-next-line eslint/no-bitwise -- Combine POSIX flags to reject symlinks and avoid blocking on devices.
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const entry = await file.stat();
    if (!entry.isFile()) { throw new Error(`Expected a regular file at ${path}.`); }
    return await file.readFile();
  } finally {
    await file.close();
  }
};

const errorMessage = (error: unknown): string => {
  if (error instanceof Error) { return error.message; }
  return String(error);
};

const readJSON = async <Value>(path: string): Promise<Value> => {
  try {
    const data = await readRegular(path);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The package reader checks the document version and fields after parsing.
    return JSON.parse(data.toString("utf8")) as Value;
  } catch (error) {
    throw new Error(`Cannot read ${path}. ${errorMessage(error)}`, { cause: error });
  }
};

const pngMagic = Buffer.from("89504e470d0a1a0a", "hex");
const headerEnd = 33;
const headerLength = 13;
const typeOffset = 12;
const widthOffset = 16;
const heightOffset = 20;
const pixelScale = 1;
const prefix = "data:image/png;base64,";

const pngSize = (data: DeepReadonly<Buffer>): Size => {
  if (
    data.length < headerEnd ||
    !data.subarray(0, pngMagic.length).equals(pngMagic) ||
    data.readUInt32BE(pngMagic.length) !== headerLength ||
    data.toString("ascii", typeOffset, widthOffset) !== "IHDR"
  ) {
    throw new Error("The image must be a PNG.");
  }
  return pixelDimensions({ height: data.readUInt32BE(heightOffset), width: data.readUInt32BE(widthOffset) }, pixelScale);
};

const dataURL = (bytes: DeepReadonly<Buffer>): string => `${prefix}${bytes.toString("base64")}`;

const pngBytes = (image: string): Buffer => {
  if (typeof image !== "string" || !image.startsWith(prefix)) {
    throw new Error("A frame is missing a PNG asset.");
  }
  return Buffer.from(image.slice(prefix.length), "base64");
};

export { dataURL, directory, errorMessage, exists, pngBytes, pngSize, readJSON, readRegular };
export { pixelDimensions as pixels, requireAssetName, requireUUID } from "#framebook/core/model";
