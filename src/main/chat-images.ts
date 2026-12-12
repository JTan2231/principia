import type { AppRequests, ChatImage } from "#src/shared/rpc";
import type { ProjectImage, TranscriptImageSource } from "#src/codex/transcript-images";
import { createHash, randomUUID } from "node:crypto";
import { dataUrl, imageBytes, imageMime, maxBase64Length, readScopedImage, unpackImage } from "./image-content";
import { maxChatImages, maxImageDataLength, maxVideoBytes } from "#src/shared/image-limits";
import { ChatVideos } from "./chat-videos";
import { ImageCopies } from "./image-copies";
import type { ImageCopy } from "./image-copies";
import { containsFile } from "#src/filesystem/paths";
import { hasText } from "#src/shared/text";
import nodePath from "node:path";
import { realpath } from "node:fs/promises";

interface ImagePart { type: "image"; url: string; }

interface ImageEntry {
  readonly image: ChatImage;
  readonly load: () => Promise<string>;
}

const posterPrefix = "poster-";
const dataHeaderAllowance = 64;
const firstImageNumber = 1;
const unavailable = "This image is unavailable in local chat history.";

class ChatImages {
  private readonly codexHome: string;
  private readonly entries = new Map<string, ImageEntry>();
  private readonly copies = new ImageCopies();

  public readonly videos: Readonly<ChatVideos>;

  public constructor(codexHome: string) {
    const directory = nodePath.join(nodePath.dirname(codexHome), "chat-videos");
    this.videos = new ChatVideos(directory);
    this.codexHome = codexHome;
  }

  public async stage(name: string, url: string): Promise<ChatImage> {
    if (typeof url !== "string" || url.length > maxImageDataLength) {
      throw new Error("Use up to 12 MiB of encoded images per message.");
    }
    const { bytes, mime } = unpackImage(url);
    await imageMime(bytes, mime);
    const copy = await this.copies.save(bytes);
    if (!copy) {
      throw new Error("Could not keep the selected image. Attach it again.");
    }
    const image = { encodedLength: url.length, id: randomUUID(), name: nodePath.basename(name).trim() || "Image" };
    this.entries.set(image.id, { image, load: async () => dataUrl(await copy()) });
    return image;
  }

  public async finishVideo(input: Readonly<AppRequests["finishVideo"]["params"]>): Promise<ChatImage> {
    const image = await this.videos.finish(input);
    const { id } = input;
    this.entries.set(image.id, { image, load: async () => this.videos.sheet(id) });
    return image;
  }

  public projector(threadId: string, cwd?: string): ProjectImage {
    return (itemId, index, source) => {
      const raw = source.url ?? source.base64 ?? "";
      const key = createHash("sha256").update(JSON.stringify([threadId, itemId, index, cwd, source.path, source.fileId]))
        .update(raw).digest("hex");
      const existing = this.entries.get(key);
      if (existing) {
        return existing.image;
      }
      const video = hasText(source.clientId) && this.videos.project(threadId, source.clientId, index);
      const image = {
        ...(source.url?.startsWith("data:") === true && { encodedLength: source.url.length }),
        id: key,
        name: source.name ?? `Image ${index + firstImageNumber}`,
        ...video,
      };
      this.entries.set(key, { image, load: this.loader(threadId, cwd, source) });
      return image;
    };
  }

  private loader(threadId: string, cwd: string | undefined, source: TranscriptImageSource): ImageEntry["load"] {
    const copy = this.inlineCopy(source);
    const path = source.path ?? "";
    const generated = source.generated === true;
    return async () => {
      if (path) {
        try {
          if (generated) {
            return await readScopedImage(await this.artifactDirectory(threadId), path);
          }
          if (hasText(cwd)) {
            return await readScopedImage(cwd, path);
          }
        } catch {
          // Codex can retain inline pixels after an artifact moves.
        }
      }
      const saved = await copy;
      if (saved) {
        return dataUrl(await saved());
      }
      throw new Error(unavailable);
    };
  }

  private inlineCopy(source: TranscriptImageSource): Promise<ImageCopy | undefined> | undefined {
    try {
      if (source.url?.startsWith("data:") === true && source.url.length <= maxBase64Length + dataHeaderAllowance) {
        return this.copies.save(unpackImage(source.url).bytes);
      }
      if (hasText(source.base64)) {
        return this.copies.save(imageBytes(source.base64));
      }
    } catch {
      // A malformed inline payload can still have a readable saved artifact.
    }
    // oxlint-disable-next-line no-undefined -- File-backed entries can omit inline pixels.
    return undefined;
  }

  private async artifactDirectory(threadId: string): Promise<string> {
    if (!/^[a-zA-Z0-9_-]+$/u.test(threadId)) {
      throw new Error(unavailable);
    }
    const home = await realpath(this.codexHome);
    return nodePath.join(home, "generated_images", threadId);
  }

  public async read(id: string): Promise<string> {
    if (id.startsWith(posterPrefix)) { return this.videos.poster(id.slice(posterPrefix.length)); }
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(unavailable);
    }
    try {
      return await entry.load();
    } catch (error) {
      // Codex can keep a file ID without the original pixels. Use the private contact sheet.
      if (entry.image.video) { return this.videos.sheet(entry.image.video.id); }
      throw error;
    }
  }

  public async inputs(images: readonly ChatImage[]): Promise<ImagePart[]> {
    this.checkAttachments(images);
    let total = 0;
    const inputs: ImagePart[] = [];
    for (const image of images) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Stop loading pixels as soon as the combined message reaches its limit.
      const url = await this.read(image.id);
      total += url.length;
      if (total > maxImageDataLength) {
        throw new Error("Use up to 12 MiB of encoded images per message.");
      }
      inputs.push({ type: "image", url });
    }
    return inputs;
  }

  private checkAttachments(images: readonly ChatImage[]): void {
    if (images.length > maxChatImages) { throw new Error("Attach up to 16 files per message."); }
    let bytes = 0;
    for (const image of images) {
      const saved = this.entries.get(image.id)?.image;
      if (!saved || saved.video?.id !== image.video?.id) { throw new Error("Attach the file again."); }
      bytes += saved.video?.size ?? 0;
    }
    if (bytes > maxVideoBytes) { throw new Error("Choose up to 100 MiB of video per message."); }
  }

  public async readMarkdown(threadId: string, cwd: string | readonly string[], path: string): Promise<string> {
    const roots = [cwd].flat();
    for (const root of roots) {
      if (!nodePath.isAbsolute(path) || containsFile(root, path)) {
        try {
          // oxlint-disable-next-line eslint/no-await-in-loop -- Prefer the first readable chat workspace.
          return await readScopedImage(root, path);
        } catch {
          // A chat can have a managed worktree as well as its project folder.
        }
      }
    }
    try {
      return await readScopedImage(await this.artifactDirectory(threadId), path);
    } catch {
      throw new Error(unavailable);
    }
  }

  public async close(): Promise<void> {
    await Promise.all([this.videos.close(), this.copies.close()]);
  }
}

export { ChatImages };
