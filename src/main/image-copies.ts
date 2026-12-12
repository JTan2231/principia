import { removeTemporaryDirectory, temporaryDirectory } from "#src/filesystem/directories";
import type { DeepReadonly } from "#src/shared/readonly";
import { FileSequence } from "#src/filesystem/sequence";
import { createHash } from "node:crypto";
import { hasText } from "#src/shared/text";
import nodePath from "node:path";
import { readRegular } from "#src/filesystem/read";
import { writePrivateFile } from "#src/filesystem/write";

type ImageCopy = () => Promise<Buffer>;

// Codex owns saved history. These private files keep bytes out of renderer state during this session.
class ImageCopies {
  private readonly reads = new FileSequence();
  private closing = false;
  private directory?: Promise<string>;
  private readonly files = new Map<string, Promise<ImageCopy | undefined>>();

  public async save(bytes: DeepReadonly<Buffer>): Promise<ImageCopy | undefined> {
    // oxlint-disable-next-line no-undefined -- During shutdown, use the saved Codex artifact if available.
    if (this.closing) { return undefined; }
    const digest = createHash("sha256").update(bytes).digest("hex");
    const existing = this.files.get(digest);
    if (existing) {
      return existing;
    }
    this.directory ??= this.createDirectory();
    const writing = this.write(this.directory, digest, bytes);
    this.files.set(digest, writing);
    return writing;
  }

  private async createDirectory(): Promise<string> {
    try {
      return await temporaryDirectory("principia-images-");
    } catch (error) {
      delete this.directory;
      throw error;
    }
  }

  private async write(directory: Readonly<Promise<string>>, digest: string, bytes: DeepReadonly<Buffer>): Promise<ImageCopy | undefined> {
    try {
      const path = nodePath.join(await directory, digest);
      const maxBytes = bytes.length;
      await writePrivateFile(path, bytes);
      return async () => this.reads.run(path, async () => readRegular(path, { maxBytes }));
    } catch {
      this.files.delete(digest);
      // oxlint-disable-next-line no-undefined -- An unavailable session copy can have a saved Codex artifact.
      return undefined;
    }
  }

  public async close(): Promise<void> {
    this.closing = true;
    await Promise.allSettled([...this.files.values(), this.reads.close()]);
    const directory = await this.directory;
    if (hasText(directory)) {
      await removeTemporaryDirectory(directory);
    }
  }
}

export { ImageCopies, type ImageCopy };
