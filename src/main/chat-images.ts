import type { AppRequests, ChatImage } from "#src/shared/rpc";
import type { ProjectImage, TranscriptImageSource } from "#src/codex/transcript-images";
import { createHash, randomUUID } from "node:crypto";
import { dataUrl, imageBytes, imageMime, maxBase64Length, readPickedImage, readScopedImage, unpackImage } from "./image-content";
import { encodedImageLength, maxChatImages, maxImageDataLength, maxVideoBytes } from "#src/shared/image-limits";
import type { AttachmentInput } from "#src/codex/ashtray-input";
import { ChatVideos } from "./chat-videos";
import type { DeepReadonly } from "#src/shared/readonly";
import { ImageCopies } from "./image-copies";
import type { ImageCopy } from "./image-copies";
import { containsFile } from "#src/filesystem/paths";
import { hasText } from "#src/shared/text";
import nodePath from "node:path";
import { realpath } from "node:fs/promises";
import { videoMimeForPath } from "./video-content";

interface ImageEntry {
  readonly image: ChatImage;
  readonly load?: () => Promise<string>;
}

const posterPrefix = "poster-";
const dataHeaderAllowance = 64;
const firstImageNumber = 1;
const unavailable = "This image is unavailable in local chat history.";

const encodedLength = (part: Readonly<AttachmentInput>): number => {
  if ("url" in part) { return part.url.length; }
  return 0;
};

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
    return this.saveImage(name, bytes, mime);
  }

  private async saveImage(name: string, bytes: DeepReadonly<Buffer>, type?: string): Promise<ChatImage> {
    const mime = await imageMime(bytes, type);
    const length = encodedImageLength(mime, bytes.length);
    if (length > maxImageDataLength) { throw new Error("Use up to 12 MiB of encoded images per message."); }
    const copy = await this.copies.save(bytes);
    if (!copy) {
      throw new Error("Could not keep the selected image. Attach it again.");
    }
    const image = { encodedLength: length, id: randomUUID(), name: nodePath.basename(name).trim() || "Image" };
    this.entries.set(image.id, { image, load: async () => dataUrl(await copy()) });
    return image;
  }

  public async select(paths: readonly string[]): Promise<ChatImage[]> {
    if (paths.length > maxChatImages) { throw new Error("Attach up to 16 files per message."); }
    const images: ChatImage[] = [];
    try {
      for (const path of paths) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- Keep only one selected file in memory.
        images.push(await this.selectFile(path));
        this.checkAttachments(images);
      }
      return images;
    } catch (error) {
      await this.discardSelection(images);
      throw error;
    }
  }

  private async discardSelection(images: readonly ChatImage[]): Promise<void> {
    await Promise.allSettled(images.map(async ({ id, video }) => {
      this.entries.delete(id);
      if (video) { await this.videos.release(video.id); }
    }));
  }

  private async selectFile(path: string): Promise<ChatImage> {
    if (hasText(videoMimeForPath(path))) {
      const image = await this.videos.select(path);
      this.entries.set(image.id, { image });
      return image;
    }
    return this.saveImage(path, await readPickedImage(path));
  }

  public async finishVideo(input: Readonly<AppRequests["finishVideo"]["params"]>): Promise<ChatImage> {
    const image = await this.videos.finish(input);
    this.entries.set(image.id, { image });
    return image;
  }

  public projector(threadId: string, cwd?: string): ProjectImage {
    return {
      files: clientId => this.videos.entries(threadId, clientId),
      image: (itemId, index, source) => this.projectImage({ cwd, index, itemId, threadId }, source),
    };
  }

  private projectImage(
    { threadId, itemId, index, cwd }: Readonly<{ threadId: string; itemId: string; index: number; cwd?: string }>,
    source: TranscriptImageSource,
  ): ChatImage {
    const raw = source.url ?? source.base64 ?? "";
    const key = createHash("sha256").update(JSON.stringify([threadId, itemId, index, cwd, source.path, source.fileId, source.video?.id]))
      .update(raw).digest("hex");
    const existing = this.entries.get(key);
    if (existing) {
      return existing.image;
    }
    const legacy = !source.video && hasText(source.clientId) && this.videos.project(threadId, source.clientId, index);
    const image = {
      ...(source.url?.startsWith("data:") === true && { encodedLength: source.url.length }),
      id: key,
      name: source.name ?? `Image ${index + firstImageNumber}`,
      ...(source.video && { video: source.video }),
      ...legacy,
    };
    this.entries.set(key, { image, ...(!source.video && { load: this.loader(threadId, cwd, source) }) });
    return image;
  }

  private loader(threadId: string, cwd: string | undefined, source: TranscriptImageSource): NonNullable<ImageEntry["load"]> {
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
    if (!entry?.load) {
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

  private async input(image: ChatImage): Promise<AttachmentInput> {
    if (image.video?.file) {
      const { id, size } = image.video;
      const path = await this.videos.path(id);
      return { id, name: image.name, path, size, type: "video" };
    }
    return { type: "image", url: await this.read(image.id) };
  }

  public async inputs(images: readonly ChatImage[]): Promise<AttachmentInput[]> {
    this.checkAttachments(images);
    let total = 0;
    const inputs: AttachmentInput[] = [];
    for (const image of images) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Stop reading as soon as the combined message reaches its limit.
      const input = await this.input(image);
      total += encodedLength(input);
      if (total > maxImageDataLength) { throw new Error("Use up to 12 MiB of encoded images per message."); }
      inputs.push(input);
    }
    return inputs;
  }

  private registered(image: ChatImage): ChatImage {
    const saved = this.entries.get(image.id)?.image;
    if (!saved || saved.video?.id !== image.video?.id || saved.video?.file !== image.video?.file ||
        saved.video?.size !== image.video?.size || saved.name !== image.name) {
      throw new Error("Attach the file again.");
    }
    return saved;
  }

  private checkAttachments(images: readonly ChatImage[]): void {
    if (images.length > maxChatImages) { throw new Error("Attach up to 16 files per message."); }
    const registered = images.map(image => this.registered(image));
    const bytes = registered.reduce((sum, image) => sum + (image.video?.size ?? 0), 0);
    const encoded = registered.reduce((sum, image) => sum + (image.encodedLength ?? 0), 0);
    if (encoded > maxImageDataLength) { throw new Error("Use up to 12 MiB of encoded images per message."); }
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
