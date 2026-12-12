import { isJsonObject, isMissingFile, readPrivateJson, writePrivateJson } from "./private-json";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import { FileSequence } from "#src/filesystem/sequence";
import { digest } from "#src/profile/locations";
import nodePath from "node:path";

interface GuidelinesStore {
  close: () => Promise<void>;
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
    const key = digest(projectId);
    return nodePath.join(dataDirectory, "ashtray-guidelines", `${key}.json`);
  };
  const writes = new FileSequence();
  return {
    close: writes.close,
    async read(projectId: string): Promise<string | null> {
      await writes.flush(pathFor(projectId));
      try {
        const value: unknown = await readPrivateJson(pathFor(projectId));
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
      const path = pathFor(projectId);
      const data: { guidelines?: string } = {};
      if (guidelines.trim()) {
        data.guidelines = guidelines;
      }
      return writes.run(path, async () => writePrivateJson(path, data));
    },
  };
};

export { ashtrayGuidelines };
