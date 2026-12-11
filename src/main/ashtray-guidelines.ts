import { isJsonObject, isMissingFile, serializeJsonWrites } from "./private-json";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import { createHash } from "node:crypto";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

interface GuidelinesStore {
  flush: () => Promise<void>;
  read: (projectId: string) => Promise<string | null>;
  write: (projectId: string, guidelines: string) => Promise<void>;
}

const readGuidelines = (value: unknown): string | null => {
  if (!isJsonObject(value)) {
    // oxlint-disable-next-line unicorn/no-null -- The guidelines RPC returns null when no valid text was saved.
    return null;
  }
  const { guidelines } = value;
  if (typeof guidelines === "string" && guidelines.length <= ASHTRAY_GUIDELINES_MAX_LENGTH && guidelines.trim()) {
    return guidelines;
  }
  // oxlint-disable-next-line unicorn/no-null -- The guidelines RPC returns null when no valid text was saved.
  return null;
};

const ashtrayGuidelines = (dataDirectory: string): GuidelinesStore => {
  const pathFor = (projectId: string): string => {
    const key = createHash("sha256").update(projectId).digest("hex");
    return nodePath.join(dataDirectory, "ashtray-guidelines", `${key}.json`);
  };
  const writes = new Map<string, ReturnType<typeof serializeJsonWrites>>();

  return {
    async flush(): Promise<void> {
      await Promise.all([...writes.values()].map(async writer => writer.flush()));
    },
    async read(projectId: string): Promise<string | null> {
      await writes.get(projectId)?.flush();
      try {
        const value: unknown = JSON.parse(await readFile(pathFor(projectId), "utf8"));
        return readGuidelines(value);
      } catch (error) {
        if (error instanceof SyntaxError || isMissingFile(error)) {
          // oxlint-disable-next-line unicorn/no-null -- The guidelines RPC returns null when no valid text was saved.
          return null;
        }
        throw error;
      }
    },
    async write(projectId: string, guidelines: string): Promise<void> {
      let writer = writes.get(projectId);
      if (!writer) {
        writer = serializeJsonWrites(pathFor(projectId));
        writes.set(projectId, writer);
      }
      const data: { guidelines?: string } = {};
      if (guidelines.trim()) {
        data.guidelines = guidelines;
      }
      return writer.write(data);
    },
  };
};

export { ashtrayGuidelines };
