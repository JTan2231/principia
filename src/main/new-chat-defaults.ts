import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NewChatDefaults } from "../shared/rpc";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";

function decodeDefaults(value: unknown): NewChatDefaults {
  if (!isJsonObject(value)) return {};
  const { type, model, effort, permissions } = value;
  const defaults: NewChatDefaults = {};
  if (type === "chat" || type === "ashtray") defaults.type = type;
  if (typeof model === "string" && model.trim() && model.length <= 256) defaults.model = model;
  if (typeof effort === "string" && effort.trim() && effort.length <= 64) defaults.effort = effort;
  if (permissions === "read-only" || permissions === "ask" || permissions === "full-access") {
    defaults.permissions = permissions;
  }
  return defaults;
}

export function newChatDefaults(dataDirectory: string) {
  const path = join(dataDirectory, "new-chat-defaults.json");
  let writes = Promise.resolve();

  return {
    async read(): Promise<NewChatDefaults> {
      await writes;
      try {
        return decodeDefaults(JSON.parse(await readFile(path, "utf8")));
      } catch (error) {
        if (error instanceof SyntaxError || isMissingFile(error)) return {};
        throw error;
      }
    },
    write({ type, model, effort, permissions }: NewChatDefaults) {
      const pending = writes.then(() => writePrivateJson(path, { type, model, effort, permissions }));
      writes = pending.catch(() => {
        // A failed write still rejects for its caller, and the next write can proceed.
      });
      return pending;
    },
    flush() {
      return writes;
    },
  };
}
