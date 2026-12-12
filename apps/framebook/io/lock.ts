import { createHash } from "node:crypto";
import { homedir } from "node:os";
import nodePath from "node:path";
import { privateDirectory } from "#src/filesystem/directories";
import { realpath } from "node:fs/promises";
import { recoverInterruptedSave } from "./native";
import { withExclusiveLock } from "#src/filesystem/lock";

const lockPath = async (path: string): Promise<string> => {
  const parent = await realpath(nodePath.dirname(path));
  const key = nodePath.join(parent, nodePath.basename(path)).normalize("NFC").toLowerCase();
  const digest = createHash("sha256").update(key).digest("hex");
  const root = nodePath.join(homedir(), "Library", "Caches", "dev.framebook.editor", "locks");
  await privateDirectory(root);
  return nodePath.join(root, `${digest}.sqlite`);
};

const withWorkspaceLock = async <Value>(path: string, task: () => Promise<Value>): Promise<Value> => {
  const busy = `Another Framebook operation is using ${path}. Retry when it finishes.`;
  return withExclusiveLock(await lockPath(path), busy, async () => {
    await recoverInterruptedSave(path);
    return task();
  });
};

export { withWorkspaceLock };
