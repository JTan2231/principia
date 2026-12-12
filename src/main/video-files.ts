import type { AppRequests, ChatImage } from "#src/shared/rpc";
import { maxVideoBytes, videoChunkBytes } from "#src/shared/image-limits";
import { mkdir, open, realpath, rm, writeFile } from "node:fs/promises";
import { previewJpeg, verifyContainer, videoChunk, videoSource } from "./video-content";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileHandle } from "node:fs/promises";
import type { VideoSource } from "./video-content";
import { constants } from "node:fs";
import nodePath from "node:path";
import { readScopedImage } from "./image-content";

interface VideoPaths { readonly clip: string; readonly poster: string; readonly sheet: string; }
type WriteChunk = Readonly<AppRequests["appendVideo"]["params"]>;
type CompleteVideo = Readonly<AppRequests["finishVideo"]["params"]>;
type ReadChunk = Readonly<AppRequests["readVideo"]["params"]>;

const videoId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const unavailable = "This video is unavailable. Attach the video again.";
const headerBytes = 4096;
const singleLink = 1;
// oxlint-disable-next-line eslint/no-bitwise -- Reject links and avoid blocking on devices.
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
// oxlint-disable-next-line eslint/no-bitwise -- Append only to an existing regular file.
const appendFlags = constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const after = async <Result>(previous: Readonly<Promise<void>>, operation: () => Promise<Result>): Promise<Result> => {
  await previous;
  return operation();
};

const settle = async (operation: Readonly<Promise<unknown>>): Promise<void> => {
  try {
    await operation;
  } catch {
    // The initiating request reports its own failure. Cleanup must still run.
  }
};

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

const readPart = async (path: string, offset: number, { limit, expected }: Readonly<{ limit: number; expected?: number }>): Promise<Buffer> => {
  const file = await open(path, readFlags);
  try {
    const entry = await file.stat();
    if (!entry.isFile() || entry.nlink !== singleLink || await realpath(path) !== path ||
        entry.size > maxVideoBytes || offset >= entry.size ||
        (typeof expected === "number" && entry.size !== expected)) {
      throw new Error(unavailable);
    }
    return await readBytes(file, offset, Math.min(limit, entry.size - offset));
  } finally {
    await file.close();
  }
};

class VideoFiles {
  private readonly directory: string;
  private readonly staging = new Map<string, VideoSource>();
  private pending = Promise.resolve();

  public constructor(directory: string) {
    this.directory = nodePath.resolve(directory);
  }

  // A release or finish must wait for all earlier chunks, including an in-flight write.
  private async mutate<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = after(this.pending, operation);
    this.pending = settle(result);
    return result;
  }

  private async paths(id: string): Promise<VideoPaths> {
    if (typeof id !== "string" || !videoId.test(id) || await realpath(this.directory) !== this.directory) {
      throw new Error(unavailable);
    }
    return {
      clip: nodePath.join(this.directory, `${id}.video`),
      poster: nodePath.join(this.directory, `${id}.jpg`),
      sheet: nodePath.join(this.directory, `${id}.frames.jpg`),
    };
  }

  public async begin(input: VideoSource): Promise<string> {
    return this.mutate(async () => {
      const source = videoSource(input);
      const id = crypto.randomUUID();
      await mkdir(this.directory, { mode: 0o700, recursive: true });
      this.staging.set(id, source);
      return id;
    });
  }

  private source(id: string): VideoSource {
    const source = this.staging.get(id);
    if (!source) { throw new Error(unavailable); }
    return source;
  }

  public async append({ id, offset, base64 }: WriteChunk): Promise<void> {
    return this.mutate(async () => {
      const source = this.source(id);
      const bytes = videoChunk(base64);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset + bytes.length > source.size) {
        throw new Error("The video data exceeds the file size.");
      }
      const { clip } = await this.paths(id);
      if (offset === 0) {
        await writeFile(clip, bytes, { flag: "wx", mode: 0o600 });
        return;
      }
      await appendPart(clip, offset, bytes);
    });
  }

  private async verify(id: string, duration: number): Promise<VideoPaths> {
    const { size, mime } = this.source(id);
    if (!Number.isFinite(duration) || duration <= 0) { throw new Error("Choose a video with a valid duration."); }
    const paths = await this.paths(id);
    const header = await readPart(paths.clip, 0, { expected: size, limit: headerBytes });
    verifyContainer(header, mime);
    return paths;
  }

  public async finish({ id, duration, poster, sheet }: CompleteVideo): Promise<ChatImage> {
    return this.mutate(async () => {
      const { name, size, mime } = this.source(id);
      const target = await this.verify(id, duration);
      const preview = await previewJpeg(poster);
      const frames = await previewJpeg(sheet);
      await writeFile(target.poster, preview, { flag: "wx", mode: 0o600 });
      await writeFile(target.sheet, frames, { flag: "wx", mode: 0o600 });
      this.staging.delete(id);
      return {
        encodedLength: sheet.length, id: crypto.randomUUID(), name,
        video: { duration, id, mime, posterId: `poster-${id}`, size },
      };
    });
  }

  public async read({ id, offset }: ReadChunk): Promise<string> {
    if (!Number.isSafeInteger(offset) || offset < 0 || this.staging.has(id)) { throw new Error(unavailable); }
    const { clip } = await this.paths(id);
    const bytes = await readPart(clip, offset, { limit: videoChunkBytes });
    return bytes.toString("base64");
  }

  public async poster(id: string): Promise<string> {
    const { poster } = await this.paths(id);
    return readScopedImage(this.directory, poster);
  }

  public async sheet(id: string): Promise<string> {
    const { sheet } = await this.paths(id);
    return readScopedImage(this.directory, sheet);
  }

  public async release(id: string): Promise<void> {
    return this.mutate(async () => {
      const paths = await this.paths(id);
      this.staging.delete(id);
      await Promise.all(Object.values(paths).map(async (path: string) => rm(path, { force: true })));
    });
  }

  public async close(): Promise<void> {
    await this.pending;
    await Promise.all([...this.staging.keys()].map(async (id) => this.release(id)));
  }
}

export { VideoFiles };
