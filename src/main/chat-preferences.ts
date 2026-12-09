import type { ModelSpeed, PermissionMode } from "#src/shared/rpc";
import { isMissingFile, serializeWrites, writePrivateJson } from "./private-json";
import { readFile, rm } from "node:fs/promises";
import type { ChatPreference } from "#src/codex/service-types";
import { createHash } from "node:crypto";
import { isDefined } from "#src/shared/optional";
import { isModelSpeed } from "#src/shared/model-speed";
import nodePath from "node:path";

const chatPreference = <Value extends string>(directory: string, accepts: (value: unknown) => value is Value): ChatPreference<Value> => {
  const pathFor = (threadId: string): string => {
    const hash = createHash("sha256").update(threadId).digest("hex");
    return nodePath.join(directory, `${hash}.json`);
  };

  const writes = serializeWrites(async ({ threadId, value }: { readonly threadId: string; readonly value?: Value }): Promise<void> => {
    const path = pathFor(threadId);
    if (isDefined(value)) {
      return writePrivateJson(path, value);
    }
    return rm(path, { force: true });
  });

  return {
    flush: writes.flush,
    async read(threadId: string): Promise<Value | undefined> {
      await writes.flush();
      try {
        const value: unknown = JSON.parse(await readFile(pathFor(threadId), "utf8"));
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
      return writes.write({ threadId });
    },
    async write(threadId: string, value: Value): Promise<void> {
      return writes.write({ threadId, value });
    },
  };
};

const chatPermissions = (dataDirectory: string): ChatPreference<PermissionMode> =>
  chatPreference(nodePath.join(dataDirectory, "chat-permissions"), (value): value is PermissionMode =>
    value === "read-only" || value === "ask" || value === "full-access");

const chatSpeeds = (dataDirectory: string): ChatPreference<ModelSpeed> =>
  chatPreference(nodePath.join(dataDirectory, "chat-speeds"), isModelSpeed);

export { chatPermissions, chatSpeeds };
