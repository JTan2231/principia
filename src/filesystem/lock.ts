import { Database } from "bun:sqlite";
import { FileSequence } from "./sequence";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { privateDirectory } from "./directories";
import { resolvedParent } from "./paths";

const waiting = new FileSequence();
const retryDelay = 25;

// Use a separate database per resource. SQLite releases the file lock if the process exits.
const acquire = async (db: Readonly<Pick<Database, "run">>, busyMessage?: string): Promise<void> => {
  db.run("PRAGMA busy_timeout = 0");
  for (;;) {
    try {
      db.run("BEGIN EXCLUSIVE");
      return;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "SQLITE_BUSY")) { throw error; }
      if (isDefined(busyMessage)) { throw new Error(busyMessage, { cause: error }); }
      // oxlint-disable-next-line eslint/no-await-in-loop -- Yield the event loop before retrying the lock.
      await Bun.sleep(retryDelay);
    }
  }
};

const withExclusiveLock = async <Value>(
  databasePath: string, busyMessage: string | undefined, task: () => Promise<Value>,
): Promise<Value> => {
  const db = new Database(databasePath, { create: true });
  try {
    await acquire(db, busyMessage);
    return await task();
  } finally {
    db.close();
  }
};

const withLock = async <Value>(key: string, task: () => Promise<Value>, busyMessage?: string): Promise<Value> => {
  const physical = nodePath.join(await resolvedParent(key), nodePath.basename(key));
  const digest = createHash("sha256").update(physical.normalize("NFC").toLowerCase()).digest("hex");
  const root = nodePath.join(homedir(), "Library", "Caches", "dev.principia.chat", "locks");
  await privateDirectory(root);
  const path = nodePath.join(root, `${digest}.sqlite`);
  if (isDefined(busyMessage)) { return withExclusiveLock(path, busyMessage, task); }
  return waiting.run(path, async () => withExclusiveLock(path, busyMessage, task));
};

export { withExclusiveLock, withLock };
