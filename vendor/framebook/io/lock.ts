import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { recoverInterruptedSave } from "./native.js";

// SQLite owns the OS file lock. A terminated process releases it automatically.
export async function withWorkspaceLock<T>(path: string, task: () => Promise<T>): Promise<T> {
  const parent = await realpath(dirname(path));
  const key = join(parent, basename(path)).normalize("NFC").toLowerCase();
  const digest = createHash("sha256").update(key).digest("hex");
  const root = join(homedir(), "Library", "Caches", "dev.framebook.editor", "locks");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const db = new Database(join(root, digest + ".sqlite"), { create: true });
  try {
    db.run("PRAGMA busy_timeout = 0");
    try {
      db.run("BEGIN EXCLUSIVE");
    } catch (error) {
      if ((error as { code?: string }).code === "SQLITE_BUSY") {
        throw new Error(`Another Framebook operation is using ${path}. Retry when it finishes.`);
      }
      throw error;
    }
    await recoverInterruptedSave(path);
    return await task();
  } finally {
    db.close();
  }
}
