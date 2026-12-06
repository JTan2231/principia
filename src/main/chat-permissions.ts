import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { PermissionMode } from "../shared/rpc";
import { isMissingFile, writePrivateJson } from "./private-json";

export function chatPermissions(dataDirectory: string) {
  const directory = join(dataDirectory, "chat-permissions");

  function pathFor(threadId: string) {
    const hash = createHash("sha256").update(threadId).digest("hex");
    return join(directory, `${hash}.json`);
  }

  return {
    async read(threadId: string): Promise<PermissionMode | undefined> {
      try {
        const value: unknown = JSON.parse(await readFile(pathFor(threadId), "utf8"));
        if (value === "read-only" || value === "ask" || value === "full-access") return value;
      } catch (error) {
        if (!isMissingFile(error) && !(error instanceof SyntaxError)) throw error;
      }
      return undefined;
    },
    write(threadId: string, value: PermissionMode) {
      return writePrivateJson(pathFor(threadId), value);
    },
    remove(threadId: string) {
      return rm(pathFor(threadId), { force: true });
    },
  };
}
