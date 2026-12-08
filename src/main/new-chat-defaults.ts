import { isJsonObject, isMissingFile, serializeJsonWrites } from "./private-json";
import type { NewChatDefaults } from "#src/shared/rpc";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

const maxModelLength = 256;
const maxEffortLength = 64;

const modelSelection = (model: unknown, effort: unknown): NewChatDefaults => {
  const selection: NewChatDefaults = {};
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
  const { type, model, effort, permissions } = value;
  const defaults: NewChatDefaults = {};
  if (type === "chat" || type === "ashtray" || type === "ashtray-observation") {
    defaults.type = type;
  }
  if (permissions === "read-only" || permissions === "ask" || permissions === "full-access") {
    defaults.permissions = permissions;
  }
  Object.assign(defaults, modelSelection(model, effort));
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
    async write({ type, model, effort, permissions }: Readonly<NewChatDefaults>): Promise<void> {
      return writes.write({ effort, model, permissions, type });
    },
  };
};

export { newChatDefaults };
