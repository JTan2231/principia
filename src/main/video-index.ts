import type { ChatImage, ChatVideo } from "#src/shared/rpc";
import { mkdir, open, realpath } from "node:fs/promises";
import { Database } from "bun:sqlite";
import nodePath from "node:path";

const privateMode = 0o600;

interface VideoRow {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly duration: number;
}
interface PendingMessage {
  readonly threadId: string;
  readonly clientId: string;
}
interface VideoMessage extends PendingMessage {
  readonly images: readonly ChatImage[];
  readonly preview: string;
}

interface Attachment {
  readonly name: string;
  readonly video: ChatVideo;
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

  public stage(id: string): void {
    this.db.transaction(() => {
      this.db.run("INSERT INTO clips (id) VALUES (?)", [id]);
      this.hold(id);
    }).immediate();
  }

  public hold(id: string): void {
    this.db.run("INSERT OR IGNORE INTO drafts SELECT id, ? FROM clips WHERE id = ? AND removed = 0", [process.pid, id]);
  }

  public finish({ name, video }: Attachment): void {
    const result = this.db.run("UPDATE clips SET name = ?, mime = ?, size = ?, duration = ? WHERE id = ? AND removed = 0",
      [name, video.mime, video.size, video.duration, video.id]);
    if (!result.changes) { throw new Error("Attach the video again."); }
  }

  public release(id: string): void {
    this.db.run("DELETE FROM drafts WHERE id = ? AND pid = ?", [id, process.pid]);
  }

  public dropDrafts(pid: number): void {
    this.db.run("DELETE FROM drafts WHERE pid = ?", [pid]);
  }

  public unused(): string[] {
    this.db.run(`UPDATE clips SET removed = 1 WHERE removed = 0
      AND NOT EXISTS (SELECT 1 FROM drafts WHERE drafts.id = clips.id)
      AND NOT EXISTS (SELECT 1 FROM messages WHERE messages.id = clips.id)`);
    return this.db.query<{ readonly id: string }, []>("SELECT id FROM clips WHERE removed = 1").all().map(({ id }) => id);
  }

  public cleaned(id: string): void {
    this.db.run("DELETE FROM clips WHERE id = ? AND removed = 1", [id]);
  }

  public attachment(threadId: string, clientId: string, position: number): Attachment | undefined {
    const row = this.db.query<VideoRow, [string, string, number]>(`SELECT clips.id, name, mime, size, duration
      FROM messages JOIN clips USING (id) WHERE threadId = ? AND clientId = ? AND position = ?`).get(threadId, clientId, position);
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
            WHERE id = ? AND removed = 0 AND duration IS NOT NULL`, [threadId, clientId, position, process.pid, preview, video.id]);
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
    return this.db.query<{ preview: string }, [string]>(
      "SELECT preview FROM messages WHERE threadId = ? AND pending = 0 AND preview <> '' LIMIT 1",
    ).get(threadId)?.preview;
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
