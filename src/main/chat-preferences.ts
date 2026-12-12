import type { ChatStartingSettings, ModelSpeed, PermissionMode } from "#src/shared/rpc";
import { isJsonObject, isMissingFile, readPrivateJson, writePrivateJson, writePrivateJsonOnce } from "./private-json";
import type { ChatPreference } from "#src/codex/service-types";
import { FileSequence } from "#src/filesystem/sequence";
import { digest } from "#src/profile/locations";
import { isModelSpeed } from "#src/shared/model-speed";
import nodePath from "node:path";
import { rm } from "node:fs/promises";
import { withLiveChat } from "./chat-lifetime";

const chatPreference = <Value>(
  profile: string, directory: string, { accepts, save = writePrivateJson }: {
    readonly accepts: (value: unknown) => value is Value;
    readonly save?: typeof writePrivateJson;
  },
): ChatPreference<Value> => {
  const pathFor = (threadId: string): string => nodePath.join(profile, directory, `${digest(threadId)}.json`);
  const writes = new FileSequence();
  return {
    close: writes.close,
    async read(threadId: string): Promise<Value | undefined> {
      await writes.flush(pathFor(threadId));
      try {
        const value: unknown = await readPrivateJson(pathFor(threadId));
        if (accepts(value)) {
          return value;
        }
      } catch (error) {
        if (!isMissingFile(error) && !(error instanceof SyntaxError)) {
          throw error;
        }
      }
      // oxlint-disable-next-line no-undefined -- An absent preference uses the chat defaults.
      return undefined;
    },
    async remove(threadId: string): Promise<void> {
      const path = pathFor(threadId);
      return writes.run(path, async () => rm(path, { force: true }));
    },
    async write(threadId: string, value: Value): Promise<void> {
      const path = pathFor(threadId);
      return writes.run(path, async () => withLiveChat(profile, threadId, async () => save(path, value)));
    },
  };
};

const chatPermissions = (dataDirectory: string): ChatPreference<PermissionMode> =>
  chatPreference(dataDirectory, "chat-permissions", { accepts: (value): value is PermissionMode =>
    value === "read-only" || value === "ask" || value === "full-access" });

const chatSpeeds = (dataDirectory: string): ChatPreference<ModelSpeed> =>
  chatPreference(dataDirectory, "chat-speeds", { accepts: isModelSpeed });

const validStartingSettings = (value: unknown): value is ChatStartingSettings =>
  isJsonObject(value) && typeof value.model === "string" && value.model.trim().length > 0 &&
  (value.effort === null || typeof value.effort === "string") && isModelSpeed(value.speed);

const chatStartingSettings = (dataDirectory: string): ChatPreference<ChatStartingSettings> =>
  chatPreference(dataDirectory, "chat-starting-settings", { accepts: validStartingSettings, save: writePrivateJsonOnce });

export { chatPermissions, chatSpeeds, chatStartingSettings };
