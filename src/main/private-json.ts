import { link, mkdir, rename, rm, writeFile } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import nodePath from "node:path";

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMissingFile = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

const linkIfAbsent = async (temporary: string, path: string): Promise<void> => {
  try {
    await link(temporary, path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) { throw error; }
  }
};

const writePrivateFile = async (path: string, contents: string, publish: (temporary: string, target: string) => Promise<void> = rename): Promise<void> => {
  await mkdir(nodePath.dirname(path), { mode: 0o700, recursive: true });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { flag: "wx", mode: 0o600 });
    await publish(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};

const writePrivateJson = async (path: string, value: unknown): Promise<void> => writePrivateFile(path, JSON.stringify(value));

const writePrivateJsonOnce = async (path: string, value: unknown): Promise<void> => writePrivateFile(path, JSON.stringify(value), linkIfAbsent);

interface SerializedWrites<Value> {
  readonly flush: () => Promise<void>;
  readonly write: (value: Value) => Promise<void>;
}

const settle = async (pending: DeepReadonly<PromiseLike<void>>): Promise<void> => {
  try {
    await pending;
  } catch {
    /* The caller receives the write failure. New writes can proceed. */
  }
};

const serializeWrites = <Value>(write: (value: Value) => Promise<void>): SerializedWrites<Value> => {
  let tail = Promise.resolve();
  const writeAfter = async (previous: DeepReadonly<PromiseLike<void>>, value: Value): Promise<void> => {
    await previous;
    await write(value);
  };
  return {
    flush: async (): Promise<void> => tail,
    write: async (value: Value): Promise<void> => {
      const pending = writeAfter(tail, value);
      tail = settle(pending);
      return pending;
    },
  };
};

const serializeJsonWrites = (path: string): SerializedWrites<unknown> =>
  serializeWrites(async (value) => writePrivateJson(path, value));

export { isJsonObject, isMissingFile, serializeJsonWrites, serializeWrites, writePrivateFile, writePrivateJson, writePrivateJsonOnce };
