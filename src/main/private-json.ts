import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import nodePath from "node:path";

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMissingFile = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

const writePrivateJson = async (path: string, value: unknown): Promise<void> => {
  await mkdir(nodePath.dirname(path), { mode: 0o700, recursive: true });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};

interface JsonWrites {
  readonly flush: () => Promise<void>;
  readonly write: (value: unknown) => Promise<void>;
}

const serializeJsonWrites = (path: string): JsonWrites => {
  let tail = Promise.resolve();
  const writeAfter = async (previous: Promise<void>, value: unknown): Promise<void> => {
    await previous;
    await writePrivateJson(path, value);
  };
  const settle = async (pending: Promise<void>): Promise<void> => {
    try {
      await pending;
    } catch {
      /* The caller receives the write failure. New writes can proceed. */
    }
  };
  return {
    flush: async (): Promise<void> => tail,
    write: async (value: unknown): Promise<void> => {
      const pending = writeAfter(tail, value);
      tail = settle(pending);
      return pending;
    },
  };
};

export { isJsonObject, isMissingFile, serializeJsonWrites, writePrivateJson };
