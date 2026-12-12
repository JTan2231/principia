import { link, open, rename, rm } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import nodePath from "node:path";
import { privateDirectory } from "./directories";

type Contents = string | DeepReadonly<Buffer>;
const privateMode = 0o600;
const defaultMode = 0o666;

const stage = async (
  path: string, data: Contents, { mode, publish }: { readonly mode?: number; readonly publish: (temporary: string) => Promise<void> },
): Promise<void> => {
  const temporary = nodePath.join(nodePath.dirname(path), `.principia-${crypto.randomUUID()}.tmp`);
  const file = await open(temporary, "wx", mode ?? defaultMode);
  try {
    try {
      await file.writeFile(data);
      // User exports use the process umask. Existing configuration files keep their exact permissions.
      if (typeof mode === "number") { await file.chmod(mode); }
    } finally {
      await file.close();
    }
    await publish(temporary);
  } finally {
    await rm(temporary, { force: true });
  }
};

interface Replacement {
  readonly mode?: number;
  readonly verify?: () => Promise<void>;
}

const replaceFile = async (path: string, data: Contents, { mode, verify }: Replacement): Promise<void> =>
  stage(path, data, {
    mode,
    publish: async temporary => {
      await verify?.();
      await rename(temporary, path);
    },
  });

const createFile = async (path: string, data: Contents, mode: number): Promise<void> =>
  stage(path, data, { mode, publish: async temporary => link(temporary, path) });

const writePrivateFile = async (path: string, data: Contents): Promise<void> => {
  await privateDirectory(nodePath.dirname(path));
  await replaceFile(path, data, { mode: privateMode });
};

export { createFile, privateMode, replaceFile, writePrivateFile };
