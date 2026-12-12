import { digest, managedDirectory } from "#src/profile/locations";
import { exists } from "#src/filesystem/paths";
import nodePath from "node:path";
import { withLock } from "#src/filesystem/lock";
import { writePrivateJson } from "./private-json";

// The existing Active jobs deletion receipt also blocks later writes from other desktops.
const deletedThreadsDirectory = (profile: string): string => nodePath.join(managedDirectory(profile), "deleted-threads");
const marker = (profile: string, threadId: string): string => nodePath.join(deletedThreadsDirectory(profile), digest(threadId));

const isDeleted = async (profile: string, threadId: string): Promise<boolean> => exists(marker(profile, threadId));

const withLiveChat = async <Value>(profile: string, threadId: string, task: () => Promise<Value>): Promise<Value> =>
  withLock(marker(profile, threadId), async () => {
    if (await isDeleted(profile, threadId)) { throw new Error("This chat was deleted."); }
    return task();
  });

const markDeleted = async (profile: string, threadId: string): Promise<void> => {
  const path = marker(profile, threadId);
  await withLock(path, async () => writePrivateJson(path, threadId));
};

export { deletedThreadsDirectory, isDeleted, markDeleted, withLiveChat };
