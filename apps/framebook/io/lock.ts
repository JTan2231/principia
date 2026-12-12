import { mkdir, realpath } from "node:fs/promises";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import nodePath from "node:path";
import { recoverInterruptedSave } from "./native";

const lockPath = async (path: string): Promise<string> => {
  const parent = await realpath(nodePath.dirname(path));
  const key = nodePath.join(parent, nodePath.basename(path)).normalize("NFC").toLowerCase();
  const digest = createHash("sha256").update(key).digest("hex");
  const root = nodePath.join(homedir(), "Library", "Caches", "dev.framebook.editor", "locks");
  await mkdir(root, { mode: 0o700, recursive: true });
  return nodePath.join(root, `${digest}.sqlite`);
};

const beginExclusive = (db: Readonly<Pick<Database, "run">>, path: string): void => {
  db.run("PRAGMA busy_timeout = 0");
  try {
    db.run("BEGIN EXCLUSIVE");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") {
      throw new Error(`Another Framebook operation is using ${path}. Retry when it finishes.`, { cause: error });
    }
    throw error;
  }
};

// SQLite owns the OS file lock. A terminated process releases it automatically.
const withWorkspaceLock = async <Value>(path: string, task: () => Promise<Value>): Promise<Value> => {
  const db = new Database(await lockPath(path), { create: true });
  try {
    beginExclusive(db, path);
    await recoverInterruptedSave(path);
    return await task();
  } finally {
    db.close();
  }
};

export { withWorkspaceLock };
