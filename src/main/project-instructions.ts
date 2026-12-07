import { isMissingFile, serializeWrites, writePrivateFile } from "./private-json";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import { createHash } from "node:crypto";
import nodePath from "node:path";
import { projectInstructionsMaxBytes } from "#src/shared/project-instructions";
import { readFile } from "node:fs/promises";

interface ProjectInstructionsStore {
  readonly flush: () => Promise<void>;
  readonly read: (projectId: string) => Promise<ProjectInstructions | null>;
  readonly write: (projectId: string, instructions: ProjectInstructions) => Promise<void>;
}

const instructionMode = {
  checkout: "<!-- Principia instruction mode: checkout -->\n",
  override: "<!-- Principia instruction mode: override -->\n",
} as const;

const validMarkdown = (markdown: string): boolean =>
  markdown.isWellFormed() && Buffer.byteLength(markdown, "utf8") <= projectInstructionsMaxBytes;

const readInstructions = (contents: string): ProjectInstructions => {
  if (contents.startsWith(instructionMode.checkout)) {
    return { markdown: contents.slice(instructionMode.checkout.length), mode: "checkout" };
  }
  if (contents.startsWith(instructionMode.override)) {
    return { markdown: contents.slice(instructionMode.override.length), mode: "override" };
  }
  throw new Error("The saved project AGENTS.md has an invalid instruction mode.");
};

const projectInstructions = (dataDirectory: string): ProjectInstructionsStore => {
  const pathFor = (projectId: string): string => {
    const key = createHash("sha256").update(projectId).digest("hex");
    return nodePath.join(dataDirectory, "project-instructions", key, "AGENTS.md");
  };
  const writes = new Map<string, ReturnType<typeof serializeWrites<string>>>();
  return {
    async flush(): Promise<void> {
      await Promise.all([...writes.values()].map(async (writer) => writer.flush()));
    },
    async read(projectId: string): Promise<ProjectInstructions | null> {
      await writes.get(projectId)?.flush();
      try {
        const contents = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(pathFor(projectId)));
        const instructions = readInstructions(contents);
        if (!validMarkdown(instructions.markdown)) {
          throw new Error("The saved project AGENTS.md exceeds 32 KiB.");
        }
        return instructions;
      } catch (error) {
        if (isMissingFile(error)) {
          // oxlint-disable-next-line unicorn/no-null -- An unconfigured project uses checkout instructions.
          return null;
        }
        throw error;
      }
    },
    async write(projectId: string, { markdown, mode }: ProjectInstructions): Promise<void> {
      if (!validMarkdown(markdown)) {
        throw new Error("Enter up to 32 KiB of UTF-8 Markdown for AGENTS.md.");
      }
      let writer = writes.get(projectId);
      if (!writer) {
        const path = pathFor(projectId);
        writer = serializeWrites(async (contents) => writePrivateFile(path, contents));
        writes.set(projectId, writer);
      }
      // Store the mode with the Markdown so a save publishes them together.
      await writer.write(instructionMode[mode] + markdown);
    },
  };
};

export { projectInstructions };
