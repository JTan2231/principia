import { createFile, privateMode, writePrivateFile } from "#src/filesystem/write";
import nodePath from "node:path";
import { privateDirectory } from "#src/filesystem/directories";
import { readRegular } from "#src/filesystem/read";

const readPrivateJson = async (path: string): Promise<unknown> => {
  const contents = await readRegular(path);
  return JSON.parse(contents.toString("utf8"));
};

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const writePrivateJson = async (path: string, value: unknown): Promise<void> => writePrivateFile(path, JSON.stringify(value));

const writePrivateJsonOnce = async (path: string, value: unknown): Promise<void> => {
  await privateDirectory(nodePath.dirname(path));
  try {
    await createFile(path, JSON.stringify(value), privateMode);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) { throw error; }
  }
};

export { isMissingFile } from "#src/filesystem/directories";
export { isJsonObject, readPrivateJson, writePrivateJson, writePrivateJsonOnce };
