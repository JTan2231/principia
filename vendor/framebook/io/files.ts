import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { pixelDimensions, type Size } from "../core/model.js";
export { pixelDimensions as pixels, requireAssetName, requireUUID } from "../core/model.js";

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (missing(error)) return false;
    throw error;
  }
}

export async function directory(path: string): Promise<void> {
  if (!(await lstat(path)).isDirectory()) {
    throw new Error(`Expected a package directory at ${path}.`);
  }
}

export async function readRegular(path: string): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error(`Expected a regular file at ${path}.`);
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export async function readJSON<T>(path: string): Promise<T> {
  try {
    return JSON.parse((await readRegular(path)).toString("utf8")) as T;
  } catch (error) {
    throw new Error(`Cannot read ${path}. ${error instanceof Error ? error.message : error}`);
  }
}

const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const prefix = "data:image/png;base64,";

export function pngSize(data: Buffer): Size {
  if (
    data.length < 33 ||
    !data.subarray(0, 8).equals(pngMagic) ||
    data.readUInt32BE(8) !== 13 ||
    data.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error("The image must be a PNG.");
  }
  return pixelDimensions({ width: data.readUInt32BE(16), height: data.readUInt32BE(20) }, 1);
}

export function dataURL(bytes: Buffer): string {
  return prefix + bytes.toString("base64");
}

export function pngBytes(image: string): Buffer {
  if (typeof image !== "string" || !image.startsWith(prefix)) {
    throw new Error("A frame is missing a PNG asset.");
  }
  return Buffer.from(image.slice(prefix.length), "base64");
}
