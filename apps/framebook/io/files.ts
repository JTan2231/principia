import type { DeepReadonly } from "#src/shared/readonly";
import type { Size } from "#framebook/core/model";
import { lstat } from "node:fs/promises";
import { pixelDimensions } from "#framebook/core/model";
import { readRegular } from "#src/filesystem/read";

const directory = async (path: string): Promise<void> => {
  const entry = await lstat(path);
  if (!entry.isDirectory()) { throw new Error(`Expected a package directory at ${path}.`); }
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

export { dataURL, directory, errorMessage, pngBytes, pngSize, readJSON };
export { readRegular } from "#src/filesystem/read";
export { exists } from "#src/filesystem/paths";
export { pixelDimensions as pixels, requireAssetName, requireUUID } from "#framebook/core/model";
