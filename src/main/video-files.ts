import type { VideoFile, VideoSource } from "./video-content";
import { maxVideoBytes, videoChunkBytes } from "#src/shared/image-limits";
import { open, realpath, rm, stat, writeFile } from "node:fs/promises";
import { verifyContainer, videoChunk, videoExtension, videoMimeForPath, videoSource } from "./video-content";
import type { AppRequests } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileHandle } from "node:fs/promises";
import { FileSequence } from "#src/filesystem/sequence";
import { constants } from "node:fs";
import nodePath from "node:path";
import { readScopedImage } from "./image-content";
import { sameIdentity } from "#src/filesystem/paths";

type WriteChunk = Readonly<AppRequests["appendVideo"]["params"]>;
type ReadChunk = Readonly<AppRequests["readVideo"]["params"]>;
interface VideoLocation extends VideoSource { readonly path: string; readonly identity: string; }
interface RemovedVideo { readonly id: string; readonly managed: number | null; readonly path: string | null; }

const videoId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const unavailable = "This video is unavailable or has changed. Attach the video again.";
const headerBytes = 4096;
const singleLink = 1;
// oxlint-disable-next-line eslint/no-bitwise -- Reject links and avoid blocking on devices.
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
// oxlint-disable-next-line eslint/no-bitwise -- Append only to an existing regular file.
const appendFlags = constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const readBytes = async (file: Readonly<Pick<FileHandle, "read">>, offset: number, size: number): Promise<Buffer> => {
  const bytes = Buffer.alloc(size);
  let read = 0;
  while (read < size) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- A file read can return part of a chunk.
    const { bytesRead } = await file.read(bytes, read, size - read, offset + read);
    if (bytesRead === 0) { throw new Error(unavailable); }
    read += bytesRead;
  }
  return bytes;
};

const appendPart = async (clip: string, offset: number, bytes: DeepReadonly<Buffer>): Promise<void> => {
  const file = await open(clip, appendFlags);
  try {
    const entry = await file.stat();
    if (!entry.isFile() || entry.nlink !== singleLink || entry.size !== offset || await realpath(clip) !== clip) { throw new Error(unavailable); }
    await file.writeFile(bytes);
  } finally {
    await file.close();
  }
};

interface ReadOptions {
  readonly offset?: number;
  readonly limit: number;
  readonly expected?: string;
}

const readPart = async (path: string, { limit, offset = 0, expected }: ReadOptions): Promise<{ bytes: Buffer; size: number; identity: string }> => {
  const file = await open(path, readFlags).catch((error: unknown) => { throw new Error(unavailable, { cause: error }); });
  try {
    const entry = await file.stat();
    const identity = JSON.stringify([entry.dev, entry.ino, entry.size, entry.mtimeMs]);
    if (entry.size > maxVideoBytes) { throw new Error("Choose a video up to 100 MiB."); }
    if (!entry.isFile() || entry.nlink !== singleLink || offset >= entry.size ||
        (typeof expected === "string" && identity !== expected) || await realpath(path) !== path || !sameIdentity(entry, await stat(path))) {
      throw new Error(unavailable);
    }
    return { bytes: await readBytes(file, offset, Math.min(limit, entry.size - offset)), identity, size: entry.size };
  } finally {
    await file.close();
  }
};

class VideoFiles {
  private readonly directory: string;
  private readonly staging = new Map<string, VideoFile>();
  private readonly writes = new FileSequence();

  public constructor(directory: string) {
    this.directory = nodePath.resolve(directory);
  }

  private async privatePath(id: string, extension: string): Promise<string> {
    if (typeof id !== "string" || !videoId.test(id) || await realpath(this.directory) !== this.directory) {
      throw new Error(unavailable);
    }
    return nodePath.join(this.directory, id + extension);
  }

  public static async select(selected: string): Promise<VideoFile> {
    const path = await realpath(selected).catch((error: unknown) => { throw new Error(unavailable, { cause: error }); });
    const mime = videoMimeForPath(selected) ?? "";
    const { bytes, identity, size } = await readPart(path, { limit: headerBytes });
    const source = videoSource({ mime, name: selected, size });
    verifyContainer(bytes, mime);
    return { ...source, id: crypto.randomUUID(), identity, managed: false, path };
  }

  public async begin(input: VideoSource): Promise<VideoFile> {
    const source = videoSource(input);
    const id = crypto.randomUUID();
    const path = await this.privatePath(id, videoExtension(source));
    const file = { ...source, id, managed: true, path };
    this.staging.set(id, file);
    return file;
  }

  private source(id: string): VideoFile {
    const source = this.staging.get(id);
    if (!source) { throw new Error(unavailable); }
    return source;
  }

  public async append({ id, offset, base64 }: WriteChunk): Promise<void> {
    return this.writes.run(id, async () => {
      const source = this.source(id);
      const bytes = videoChunk(base64);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset + bytes.length > source.size) {
        throw new Error("The video data exceeds the file size.");
      }
      const clip = await this.privatePath(id, videoExtension(source));
      if (offset === 0) {
        await writeFile(clip, bytes, { flag: "wx", mode: 0o600 });
        return;
      }
      await appendPart(clip, offset, bytes);
    });
  }

  public async finish(id: string): Promise<VideoFile> {
    return this.writes.run(id, async () => {
      const source = this.source(id);
      const { size, identity, bytes } = await readPart(source.path, { limit: headerBytes });
      if (size !== source.size) { throw new Error("The video is incomplete. Attach it again."); }
      verifyContainer(bytes, source.mime);
      this.staging.delete(id);
      return { ...source, identity };
    });
  }

  public static async path({ path, identity }: VideoLocation): Promise<string> {
    try {
      await readPart(path, { expected: identity, limit: headerBytes });
      return path;
    } catch (error) {
      throw new Error(unavailable, { cause: error });
    }
  }

  public async read({ id, offset }: ReadChunk, location: VideoLocation | null): Promise<Buffer> {
    if (!Number.isSafeInteger(offset) || offset < 0 || this.staging.has(id)) { throw new Error(unavailable); }
    const path = location?.path ?? await this.privatePath(id, ".video");
    const { bytes } = await readPart(path, { expected: location?.identity, limit: videoChunkBytes, offset });
    return bytes;
  }

  public async poster(id: string): Promise<string> {
    return readScopedImage(this.directory, await this.privatePath(id, ".jpg"));
  }

  public async sheet(id: string): Promise<string> {
    return readScopedImage(this.directory, await this.privatePath(id, ".frames.jpg"));
  }

  public async release({ id, managed, path }: RemovedVideo): Promise<void> {
    if (managed === 0) { return; }
    return this.writes.run(id, async () => {
      this.staging.delete(id);
      if (path !== null) {
        if (typeof videoMimeForPath(path) !== "string" || await this.privatePath(id, nodePath.extname(path)) !== path) { throw new Error(unavailable); }
        await rm(path, { force: true });
        return;
      }
      // Older attachments used the .video extension and a separate poster and sheet.
      await Promise.all([".video", ".jpg", ".frames.jpg"].map(async (extension) =>
        rm(await this.privatePath(id, extension), { force: true })));
    });
  }

  public async close(): Promise<void> {
    await this.writes.flush();
  }
}

export { type RemovedVideo, VideoFiles, type VideoLocation };
