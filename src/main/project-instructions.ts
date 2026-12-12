import { FileSequence } from "#src/filesystem/sequence";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import { digest } from "#src/profile/locations";
import { isMissingFile } from "#src/filesystem/directories";
import nodePath from "node:path";
import { projectInstructionsMaxBytes } from "#src/shared/project-instructions";
import { readRegular } from "#src/filesystem/read";
import { writePrivateFile } from "#src/filesystem/write";

interface ProjectInstructionsStore {
  readonly close: () => Promise<void>;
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
    const key = digest(projectId);
    return nodePath.join(dataDirectory, "project-instructions", key, "AGENTS.md");
  };
  const writes = new FileSequence();
  return {
    close: writes.close,
    async read(projectId: string): Promise<ProjectInstructions | null> {
      await writes.flush(pathFor(projectId));
      try {
        const contents = new TextDecoder("utf-8", { fatal: true }).decode(await readRegular(pathFor(projectId)));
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
      const path = pathFor(projectId);
      return writes.run(path, async () => writePrivateFile(path, instructionMode[mode] + markdown));
    },
  };
};

export { projectInstructions };
