import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AshtrayChat } from "../shared/rpc";
import { isMissingFile, writePrivateJson } from "./private-json";

export function ashtrayChats(dataDirectory: string) {
  const directory = join(dataDirectory, "ashtray-chats");

  function pathFor(threadId: string) {
    return join(directory, `${createHash("sha256").update(threadId).digest("hex")}.json`);
  }

  return {
    async read(threadId: string): Promise<AshtrayChat | null> {
      try {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The private store is written by write() below.
        return JSON.parse(await readFile(pathFor(threadId), "utf8")) as AshtrayChat | null;
      } catch (error) {
        if (isMissingFile(error)) return null;
        throw error;
      }
    },
    write(threadId: string, value: AshtrayChat) {
      return writePrivateJson(pathFor(threadId), value);
    },
    async remove(threadId: string) {
      await rm(pathFor(threadId), { force: true });
    },
  };
}
