import { isJsonObject, isMissingFile, serializeJsonWrites } from "./private-json";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

interface GuidelinesStore {
  flush: () => Promise<void>;
  read: () => Promise<string | null>;
  write: (guidelines: string) => Promise<void>;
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
  const path = nodePath.join(dataDirectory, "ashtray-guidelines.json");
  const writes = serializeJsonWrites(path);

  return {
    flush: writes.flush,
    async read(): Promise<string | null> {
      await writes.flush();
      try {
        const value: unknown = JSON.parse(await readFile(path, "utf8"));
        return readGuidelines(value);
      } catch (error) {
        if (error instanceof SyntaxError || isMissingFile(error)) {
          // oxlint-disable-next-line unicorn/no-null -- The guidelines RPC returns null when no valid text was saved.
          return null;
        }
        throw error;
      }
    },
    async write(guidelines: string): Promise<void> {
      const data: { guidelines?: string } = {};
      if (guidelines.trim()) {
        data.guidelines = guidelines;
      }
      return writes.write(data);
    },
  };
};

export { ashtrayGuidelines };
