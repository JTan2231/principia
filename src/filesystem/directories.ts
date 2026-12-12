import { mkdir, mkdtemp, rm } from "node:fs/promises";
import nodePath from "node:path";
import { tmpdir } from "node:os";

const isMissingFile = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

const privateDirectory = async (path: string): Promise<void> => {
  await mkdir(path, { mode: 0o700, recursive: true });
};

const temporaryDirectory = async (prefix: string): Promise<string> => mkdtemp(nodePath.resolve(tmpdir(), prefix));

const removeTemporaryDirectory = async (directory: string): Promise<void> => rm(directory, { force: true, recursive: true });

export { isMissingFile, privateDirectory, removeTemporaryDirectory, temporaryDirectory };
