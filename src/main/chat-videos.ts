import type { AppRequests, ChatImage } from "#src/shared/rpc";
import type { CloudDestination, UploadedFile } from "./video-upload";
import type { VideoFile } from "./video-content";
import { VideoFiles } from "./video-files";
import { VideoIndex } from "./video-index";
import type { VideoMessage } from "./video-index";
import { uploadVideo } from "./video-upload";

type Params<Key extends keyof AppRequests> = Readonly<AppRequests[Key]["params"]>;
const unavailable = "The local video is unavailable. Attach the video again.";

const fileAttachment = ({ id, name, size, mime }: VideoFile): ChatImage => ({
  id: crypto.randomUUID(), name, video: { file: true, id, mime, size },
});

class ChatVideos {
  private readonly directory: string;
  private readonly files: VideoFiles;
  private readonly registered = new Set<string>();
  private index?: VideoIndex;
  private opening?: Promise<void>;

  public constructor(directory: string) {
    this.directory = directory;
    this.files = new VideoFiles(directory);
  }

  public async initialize(): Promise<void> {
    this.opening ??= this.open();
    return this.opening;
  }

  private async open(): Promise<void> {
    try {
      this.index = await VideoIndex.open(this.directory);
      await this.collect();
    } catch {
      // Keep image-only conversations available if the private video store cannot open.
    }
  }

  private database(): VideoIndex {
    if (!this.index) { throw new Error("Could not open video storage. Check disk space and restart Principia."); }
    return this.index;
  }

  private register(file: VideoFile): void {
    this.database().stage(file);
    this.registered.add(file.id);
  }

  public async select(path: string): Promise<ChatImage> {
    await this.initialize();
    const file = await VideoFiles.select(path);
    this.register(file);
    return fileAttachment(file);
  }

  public async begin(input: Params<"beginVideo">): Promise<string> {
    await this.initialize();
    const file = await this.files.begin(input);
    this.register(file);
    return file.id;
  }

  public async append(input: Params<"appendVideo">): Promise<void> {
    return this.files.append(input);
  }

  public async finish(input: Params<"finishVideo">): Promise<ChatImage> {
    const file = await this.files.finish(input.id);
    this.database().finish(file);
    return fileAttachment(file);
  }

  public entries(threadId: string, clientId: string): ReturnType<VideoIndex["entries"]> {
    const entries = this.index?.entries(threadId, clientId) ?? [];
    for (const { video } of entries) { this.registered.add(video.id); }
    return entries;
  }

  public async path(id: string): Promise<string> {
    if (!this.registered.has(id)) { throw new Error(unavailable); }
    const location = this.database().location(id);
    if (!location) { throw new Error(unavailable); }
    return VideoFiles.path(location);
  }

  public project(threadId: string, clientId: string, position: number): ReturnType<VideoIndex["attachment"]> {
    const attachment = this.index?.attachment(threadId, clientId, position);
    if (attachment) { this.registered.add(attachment.video.id); }
    return attachment;
  }

  public async read(input: Params<"readVideo">): Promise<string> {
    if (!this.registered.has(input.id)) { throw new Error(unavailable); }
    const bytes = await this.files.read(input, this.database().location(input.id));
    return bytes.toString("base64");
  }

  // Only a cloud transport can supply this capability. The local App Server has no upload method.
  public async upload(id: string, destination: CloudDestination): Promise<UploadedFile> {
    if (!this.registered.has(id)) { throw new Error(unavailable); }
    const file = this.database().location(id);
    if (!file) { throw new Error(unavailable); }
    return uploadVideo(destination, file, async offset => this.files.read({ id, offset }, file));
  }

  public async poster(id: string): Promise<string> {
    if (!this.registered.has(id)) { throw new Error(unavailable); }
    return this.files.poster(id);
  }

  public async sheet(id: string): Promise<string> {
    if (!this.registered.has(id)) { throw new Error(unavailable); }
    return this.files.sheet(id);
  }

  public hold(id: string): void {
    if (this.registered.has(id)) { this.database().hold(id); }
  }

  public async release(id: string): Promise<void> {
    if (this.registered.has(id)) {
      this.database().release(id);
      await this.collect();
    }
  }

  public async bind(message: VideoMessage): Promise<void> {
    await this.initialize();
    this.database().bind(message);
  }

  public async confirm(threadId: string, clientId: string): Promise<void> {
    await this.initialize();
    this.database().confirm(threadId, clientId);
  }

  public pending(): ReturnType<VideoIndex["pending"]> {
    return this.index?.pending() ?? [];
  }

  public async unbind(threadId: string, clientId: string): Promise<void> {
    this.database().unbind(threadId, clientId);
    await this.collect();
  }

  public preview(threadId: string): string | undefined {
    return this.index?.preview(threadId);
  }

  public hasVideos(threadId: string): boolean {
    return this.index?.hasVideos(threadId) === true;
  }

  public async fork(sourceId: string, threadId: string, clientIds: readonly string[]): Promise<void> {
    await this.initialize();
    this.database().fork(sourceId, threadId, clientIds);
  }

  public async retain(threadId: string, clientIds: readonly string[]): Promise<void> {
    this.database().retain(threadId, clientIds);
    await this.collect();
  }

  public async forget(threadId: string): Promise<void> {
    if (this.hasVideos(threadId)) {
      this.database().forget(threadId);
      await this.collect();
    }
  }

  private async collect(): Promise<void> {
    const index = this.database();
    await Promise.allSettled(index.unused().map(async (file) => {
      this.registered.delete(file.id);
      await this.files.release(file);
      // Leave the removal record for the next launch if file cleanup failed.
      index.cleaned(file.id);
    }));
  }

  public async close(): Promise<void> {
    await this.opening;
    await this.files.close();
    if (this.index) {
      this.index.dropDrafts(process.pid);
      await this.collect();
      this.index.close();
    }
  }
}

export { ChatVideos };
