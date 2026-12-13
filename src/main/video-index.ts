import type { RemovedVideo, VideoLocation } from "./video-files";
import { mkdir, open, realpath } from "node:fs/promises";
import { videoFileEntriesSql, videoPreviewSql } from "#src/profile/video-entries";
import type { ChatVideo } from "#src/shared/rpc";
import { Database } from "bun:sqlite";
import type { VideoFile } from "./video-content";
import nodePath from "node:path";

const privateMode = 0o600;

interface VideoRow {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly duration: number;
}
interface FileRow extends Omit<VideoFile, "managed" | "identity"> {
  readonly position: number;
}
interface PendingMessage {
  readonly threadId: string;
  readonly clientId: string;
}
interface VideoMessage extends PendingMessage {
  readonly images: readonly { readonly video?: Pick<ChatVideo, "id" | "file"> }[];
  readonly preview: string;
}

interface Attachment {
  readonly name: string;
  readonly video: ChatVideo;
}

interface FileAttachment extends Attachment {
  readonly position: number;
  readonly path: string;
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
};

// Multiple desktop instances can share a profile. Keep draft ownership separate from saved turns.
class VideoIndex {
  private readonly db: Database;

  public static async open(directory: string): Promise<VideoIndex> {
    await mkdir(directory, { mode: 0o700, recursive: true });
    if (await realpath(directory) !== directory) { throw new Error("The video folder is unavailable."); }
    const path = nodePath.join(directory, "index.sqlite");
    const handle = await open(path, "a", privateMode);
    await handle.close();
    if (await realpath(path) !== path) { throw new Error("The video index is unavailable."); }
    return new VideoIndex(path);
  }

  private constructor(path: string) {
    this.db = new Database(path, { strict: true });
    this.db.run("PRAGMA busy_timeout = 3000");
    this.db.run("PRAGMA foreign_keys = ON");
    this.db.run(`CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY, name TEXT, mime TEXT, size INTEGER, duration REAL, removed INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS video_files (
      id TEXT PRIMARY KEY REFERENCES clips(id) ON DELETE CASCADE, path TEXT NOT NULL, identity TEXT, managed INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT REFERENCES clips(id), pid INTEGER, PRIMARY KEY(id, pid)
    );
    CREATE TABLE IF NOT EXISTS messages (
      threadId TEXT, clientId TEXT, position INTEGER, id TEXT REFERENCES clips(id), pending INTEGER, preview TEXT,
      PRIMARY KEY(threadId, clientId, position)
    );
    CREATE INDEX IF NOT EXISTS video_messages ON messages(id)`);
    for (const { pid } of this.db.query<{ pid: number }, []>("SELECT DISTINCT pid FROM drafts").all()) {
      if (pid === process.pid || !alive(pid)) { this.dropDrafts(pid); }
    }
  }

  public stage({ id, name, mime, size, path, identity, managed }: VideoFile): void {
    this.db.transaction(() => {
      this.db.run("INSERT INTO clips (id, name, mime, size) VALUES (?, ?, ?, ?)", [id, name, mime, size]);
      // Native selections already have an identity. Record private destinations before writing the first chunk.
      this.db.run("INSERT INTO video_files (id, path, identity, managed) VALUES (?, ?, NULLIF(?, ''), ?)",
        [id, path, identity ?? "", Number(managed)]);
      this.hold(id);
    }).immediate();
  }

  public hold(id: string): void {
    this.db.run("INSERT OR IGNORE INTO drafts SELECT id, ? FROM clips WHERE id = ? AND removed = 0", [process.pid, id]);
  }

  public finish({ id, identity }: VideoFile): void {
    if (typeof identity !== "string") { throw new TypeError("Attach the video again."); }
    const result = this.db.run(`UPDATE video_files SET identity = ? WHERE id = ? AND identity IS NULL
      AND EXISTS (SELECT 1 FROM clips WHERE clips.id = video_files.id AND removed = 0)`, [identity, id]);
    if (!result.changes) { throw new Error("Attach the video again."); }
  }

  public release(id: string): void {
    this.db.run("DELETE FROM drafts WHERE id = ? AND pid = ?", [id, process.pid]);
  }

  public dropDrafts(pid: number): void {
    this.db.run("DELETE FROM drafts WHERE pid = ?", [pid]);
  }

  public unused(): RemovedVideo[] {
    this.db.run(`UPDATE clips SET removed = 1 WHERE removed = 0
      AND NOT EXISTS (SELECT 1 FROM drafts WHERE drafts.id = clips.id)
      AND NOT EXISTS (SELECT 1 FROM messages WHERE messages.id = clips.id)`);
    return this.db.query<RemovedVideo, []>("SELECT id, path, managed FROM clips LEFT JOIN video_files USING (id) WHERE removed = 1").all();
  }

  public cleaned(id: string): void {
    this.db.run("DELETE FROM clips WHERE id = ? AND removed = 1", [id]);
  }

  public location(id: string): VideoLocation | null {
    return this.db.query<VideoLocation, [string]>(`SELECT path, identity, name, mime, size FROM video_files JOIN clips USING (id)
      WHERE id = ? AND removed = 0 AND identity IS NOT NULL`).get(id);
  }

  public entries(threadId: string, clientId: string): FileAttachment[] {
    return this.db.query<FileRow, [string, string]>(videoFileEntriesSql).all(threadId, clientId)
      .map(({ name, path, position, id, mime, size }) => ({ name, path, position, video: { file: true, id, mime, size } }));
  }

  public attachment(threadId: string, clientId: string, position: number): Attachment | undefined {
    const row = this.db.query<VideoRow, [string, string, number]>(`SELECT clips.id, name, mime, size, duration
      FROM messages JOIN clips USING (id) WHERE threadId = ? AND clientId = ? AND position = ? AND duration IS NOT NULL`).get(threadId, clientId, position);
    if (row) {
      const { name, ...video } = row;
      return { name, video: { ...video, posterId: `poster-${video.id}` } };
    }
    // oxlint-disable-next-line no-undefined -- Ordinary images have no local video record.
    return undefined;
  }

  public bind({ threadId, clientId, images, preview }: VideoMessage): void {
    this.db.transaction(() => {
      for (const [position, { video }] of images.entries()) {
        if (video) {
          const result = this.db.run(`INSERT INTO messages SELECT ?, ?, ?, id, ?, ? FROM clips
            WHERE id = ? AND removed = 0 AND CASE WHEN ? THEN
              EXISTS (SELECT 1 FROM video_files WHERE video_files.id = clips.id AND identity IS NOT NULL)
              ELSE duration IS NOT NULL END`, [threadId, clientId, position, process.pid, preview, video.id, Number(video.file === true)]);
          if (!result.changes) { throw new Error("Attach the video again."); }
        }
      }
    }).immediate();
  }

  public confirm(threadId: string, clientId: string): void {
    this.db.run("UPDATE messages SET pending = 0 WHERE threadId = ? AND clientId = ?", [threadId, clientId]);
  }

  public pending(): PendingMessage[] {
    return this.db.query<PendingMessage & { readonly pending: number }, []>(
      "SELECT DISTINCT threadId, clientId, pending FROM messages WHERE pending <> 0",
    ).all().filter(({ pending }) => pending === process.pid || !alive(pending));
  }

  public unbind(threadId: string, clientId: string): void {
    this.db.run("DELETE FROM messages WHERE threadId = ? AND clientId = ? AND pending <> 0", [threadId, clientId]);
  }

  public preview(threadId: string): string | undefined {
    return this.db.query<{ preview: string }, [string]>(videoPreviewSql).get(threadId)?.preview;
  }

  public hasVideos(threadId: string): boolean {
    return Boolean(this.db.query("SELECT 1 FROM messages WHERE threadId = ? LIMIT 1").get(threadId));
  }

  public fork(sourceId: string, threadId: string, clientIds: readonly string[]): void {
    this.db.run(`INSERT INTO messages SELECT ?, clientId, position, id, 0, preview FROM messages
      WHERE threadId = ? AND clientId IN (SELECT value FROM json_each(?))`, [threadId, sourceId, JSON.stringify(clientIds)]);
  }

  public retain(threadId: string, clientIds: readonly string[]): void {
    this.db.run(`DELETE FROM messages WHERE threadId = ? AND pending = 0 AND clientId NOT IN (SELECT value FROM json_each(?))`,
      [threadId, JSON.stringify(clientIds)]);
  }

  public forget(threadId: string): void {
    this.db.run("DELETE FROM messages WHERE threadId = ?", [threadId]);
  }

  public close(): void {
    this.db.close();
  }
}

export { VideoIndex, type VideoMessage };
