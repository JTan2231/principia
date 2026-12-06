import { isMissingFile, writePrivateJson } from "./private-json";
import { readFile, rm } from "node:fs/promises";
import type { CodexServiceOptions } from "#src/codex/service-types";
import type { PermissionMode } from "#src/shared/rpc";
import { createHash } from "node:crypto";
import nodePath from "node:path";

const chatPermissions = (dataDirectory: string): NonNullable<CodexServiceOptions["chatPermissions"]> => {
  const directory = nodePath.join(dataDirectory, "chat-permissions");

  const pathFor = (threadId: string): string => {
    const hash = createHash("sha256").update(threadId).digest("hex");
    return nodePath.join(directory, `${hash}.json`);
  };

  return {
    async read(threadId: string): Promise<PermissionMode | undefined> {
      try {
        const value: unknown = JSON.parse(await readFile(pathFor(threadId), "utf8"));
        if (value === "read-only" || value === "ask" || value === "full-access") {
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
      return rm(pathFor(threadId), { force: true });
    },
    async write(threadId: string, value: PermissionMode): Promise<void> {
      return writePrivateJson(pathFor(threadId), value);
    },
  };
};

export { chatPermissions };
