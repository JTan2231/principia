import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AshtrayChat } from "../shared/rpc";

export function ashtrayChats(dataDirectory: string) {
  const directory = join(dataDirectory, "ashtray-chats");

  function pathFor(threadId: string) {
    return join(directory, `${createHash("sha256").update(threadId).digest("hex")}.json`);
  }

  return {
    async read(threadId: string): Promise<AshtrayChat | null> {
      try {
        return JSON.parse(await readFile(pathFor(threadId), "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async write(threadId: string, value: AshtrayChat) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = pathFor(threadId);
      const temporary = `${path}.${crypto.randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    },
    async remove(threadId: string) {
      await rm(pathFor(threadId), { force: true });
    },
  };
}
