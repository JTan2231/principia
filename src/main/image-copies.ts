import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import { createHash } from "node:crypto";
import { hasText } from "#src/shared/text";
import nodePath from "node:path";
import { tmpdir } from "node:os";

// Codex owns saved history. These private files keep bytes out of renderer state during this session.
class ImageCopies {
  private directory?: Promise<string>;
  private readonly files = new Map<string, Promise<string | undefined>>();

  public async save(bytes: DeepReadonly<Buffer>): Promise<string | undefined> {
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
      return await mkdtemp(nodePath.join(tmpdir(), "principia-images-"));
    } catch (error) {
      delete this.directory;
      throw error;
    }
  }

  private async write(directory: Readonly<Promise<string>>, digest: string, bytes: DeepReadonly<Buffer>): Promise<string | undefined> {
    try {
      const path = nodePath.join(await directory, digest);
      await writeFile(path, bytes, { mode: 0o600 });
      return path;
    } catch {
      this.files.delete(digest);
      // oxlint-disable-next-line no-undefined -- An unavailable session copy can have a saved Codex artifact.
      return undefined;
    }
  }

  public async close(): Promise<void> {
    await Promise.all(this.files.values());
    const directory = await this.directory;
    if (hasText(directory)) {
      await rm(directory, { force: true, recursive: true });
    }
  }
}

export { ImageCopies };
