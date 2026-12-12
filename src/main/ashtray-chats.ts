import { ashtrayChatPath, ashtrayStore } from "#src/profile/locations";
import { isDeleted, withLiveChat } from "./chat-lifetime";
import { isMissingFile, readPrivateJson, writePrivateJson } from "./private-json";
import type { AshtrayChat } from "#src/shared/rpc";
import type { AshtrayStorage } from "#src/codex/ashtray";
import { FileSequence } from "#src/filesystem/sequence";
import { rm } from "node:fs/promises";
import { savedChat } from "./saved-ashtray-chat";

const readChat = async (path: string): Promise<AshtrayChat | null> => {
  try {
    const value = await readPrivateJson(path);
    if (!savedChat(value)) {
      throw new Error("The saved Ashtray chat has an invalid format.");
    }
    return value;
  } catch (error) {
    if (isMissingFile(error)) {
      // oxlint-disable-next-line unicorn/no-null -- Ashtray storage returns null for an absent chat.
      return null;
    }
    throw error;
  }
};

const ashtrayChats = (profile: string): AshtrayStorage => {
  const writes = new FileSequence();
  return {
    close: writes.close,
    async read(threadId): Promise<AshtrayChat | null> {
      const path = ashtrayChatPath(profile, threadId);
      await writes.flush(path);
      return readChat(path);
    },
    async remove(threadId): Promise<void> {
      const path = ashtrayChatPath(profile, threadId);
      await writes.run(path, async () => rm(path, { force: true }));
    },
    async replace(threadId, expected, value): Promise<boolean> {
      const path = ashtrayChatPath(profile, threadId);
      return writes.run(path, async () => {
        try {
          return await withLiveChat(profile, threadId, async () => {
            // Compare the draft, approval and implementation attempts in the same snapshot.
            if (JSON.stringify(await readChat(path)) !== JSON.stringify(expected)) { return false; }
            await writePrivateJson(path, value);
            return true;
          });
        } catch (error) {
          if (await isDeleted(profile, threadId)) { return false; }
          throw error;
        }
      });
    },
    store: (projectId) => ashtrayStore(profile, projectId),
  };
};

export { ashtrayChats };
