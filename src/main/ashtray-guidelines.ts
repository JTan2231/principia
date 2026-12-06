import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "../shared/ashtray";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";

export function ashtrayGuidelines(dataDirectory: string) {
  const path = join(dataDirectory, "ashtray-guidelines.json");
  let writes = Promise.resolve();

  return {
    async read(): Promise<string | null> {
      await writes;
      try {
        const value: unknown = JSON.parse(await readFile(path, "utf8"));
        if (!isJsonObject(value)) return null;
        const { guidelines } = value;
        return typeof guidelines === "string" && guidelines.length <= ASHTRAY_GUIDELINES_MAX_LENGTH &&
          guidelines.trim() ? guidelines : null;
      } catch (error) {
        if (error instanceof SyntaxError || isMissingFile(error)) return null;
        throw error;
      }
    },
    write(guidelines: string) {
      const pending = writes.then(() => writePrivateJson(path, guidelines.trim() ? { guidelines } : {}));
      writes = pending.catch(() => {
        // Report the failure to the caller and let the next write proceed.
      });
      return pending;
    },
    flush() {
      return writes;
    },
  };
}
