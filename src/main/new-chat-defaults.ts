import { isJsonObject, isMissingFile, serializeJsonWrites } from "./private-json";
import type { NewChatDefaults } from "#src/shared/rpc";
import { isModelSpeed } from "#src/shared/model-speed";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

const maxModelLength = 256;
const maxEffortLength = 64;

const modelSelection = (model: unknown, effort: unknown, speed: unknown): NewChatDefaults => {
  const selection: NewChatDefaults = { speed: "normal" };
  if (isModelSpeed(speed)) { selection.speed = speed; }
  if (typeof model === "string" && model.trim() && model.length <= maxModelLength) {
    selection.model = model;
  }
  if (typeof effort === "string" && effort.trim() && effort.length <= maxEffortLength) {
    selection.effort = effort;
  }
  return selection;
};

const decodeDefaults = (value: unknown): NewChatDefaults => {
  if (!isJsonObject(value)) {
    return {};
  }
  const { type, model, effort, permissions, speed } = value;
  const defaults = modelSelection(model, effort, speed);
  if (type === "chat" || type === "ashtray" || type === "ashtray-observation") {
    defaults.type = type;
  }
  if (permissions === "read-only" || permissions === "ask" || permissions === "full-access") {
    defaults.permissions = permissions;
  }
  return defaults;
};

interface DefaultsStore {
  flush: () => Promise<void>;
  read: () => Promise<NewChatDefaults>;
  write: (defaults: Readonly<NewChatDefaults>) => Promise<void>;
}

const newChatDefaults = (dataDirectory: string): DefaultsStore => {
  const path = nodePath.join(dataDirectory, "new-chat-defaults.json");
  const writes = serializeJsonWrites(path);

  return {
    flush: writes.flush,
    async read(): Promise<NewChatDefaults> {
      await writes.flush();
      try {
        return decodeDefaults(JSON.parse(await readFile(path, "utf8")));
      } catch (error) {
        if (error instanceof SyntaxError || isMissingFile(error)) {
          return {};
        }
        throw error;
      }
    },
    async write({ type, model, effort, permissions, speed }: Readonly<NewChatDefaults>): Promise<void> {
      return writes.write({ effort, model, permissions, speed, type });
    },
  };
};

export { newChatDefaults };
