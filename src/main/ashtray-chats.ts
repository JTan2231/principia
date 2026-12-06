import { isMissingFile, writePrivateJson } from "./private-json";
import { readFile, rm } from "node:fs/promises";
import type { AshtrayChat } from "#src/shared/rpc";
import type { AshtrayStorage } from "#src/codex/ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import { createHash } from "node:crypto";
import nodePath from "node:path";
import { savedChat } from "./saved-records";

const ashtrayChats = (dataDirectory: string): AshtrayStorage => {
  const directory = nodePath.join(dataDirectory, "ashtray-chats");

  const pathFor = (threadId: string): string => nodePath.join(directory, `${createHash("sha256").update(threadId).digest("hex")}.json`);

  return {
    async read(threadId: string): Promise<AshtrayChat | null> {
      try {
        const value: unknown = JSON.parse(await readFile(pathFor(threadId), "utf8"));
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
    },
    async remove(threadId: string): Promise<void> {
      await rm(pathFor(threadId), { force: true });
    },
    async write(threadId: string, value: DeepReadonly<AshtrayChat>): Promise<void> {
      return writePrivateJson(pathFor(threadId), value);
    },
  };
};

export { ashtrayChats };
