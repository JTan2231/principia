import { videoFileEntriesSql, videoPreviewSql } from "../../src/profile/video-entries";
import type { VideoReference } from "../../src/profile/video-context";
import { Database } from "bun:sqlite";
import { ashtrayChatPath, codexDirectory, discussionsPath } from "../../src/profile/locations";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { itemRecord, list, object, strings } from "./codex-items";
import type { Fields, SearchThread } from "./codex-items";
import { searchLegacy } from "./legacy";
import type { SearchKind, SearchRecord } from "./search";

const stateFile = "state_5.sqlite";
const historyFile = "thread_history_1.sqlite";
const discussionSource = "principia-ashtray-discussion";
const backgroundSources = new Set(["principia-ashtray-revision", "principia-telete-report"]);
const desktopSources = new Set(["vscode", "appServer", "app_server"]);
const millisecondsPerSecond = 1000;
const previewLength = 200;

interface ThreadRow {
  readonly id: string;
  readonly source: string;
  readonly name: string | null;
  readonly title: string | null;
  readonly rollout_path: string | null;
  readonly thread_source: string | null;
  readonly agent_path: string | null;
  readonly agent_nickname: string | null;
  readonly agent_role: string | null;
  readonly attached_thread_parent_id: string | null;
  readonly history_mode: string | null;
  readonly updated_at_ms: number | null;
  readonly updated_at: number | null;
}

interface ItemRow {
  readonly turn_id: string;
  readonly item_id: string;
  readonly created_at_ms: number;
  readonly item_json: string;
}

interface Discussion {
  readonly parentThreadId: string;
  readonly firstClientId: string;
  readonly firstTurnId?: string;
  readonly question: string;
  readonly forkedDiscussion: boolean;
}

type Offer = (record: SearchRecord) => void;

const optional = <Value>(read: () => Value): Value | undefined => {
  try {
    return read();
  } catch (error) {
    if (object(error).code !== "ENOENT") {
      throw error;
    }
  }
};

const openDatabase = (path: string): Database | undefined => {
  const info = optional(() => statSync(path));
  if (!info) {
    return;
  }
  if (!info.isFile()) {
    throw new Error(`Expected a Codex database at ${path}.`);
  }
  const database = new Database(path, { readonly: true, strict: true });
  try {
    database.exec("PRAGMA query_only = ON");
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
};

const openCodexState = (profile: string): Database | undefined => openDatabase(join(codexDirectory(profile), stateFile));

// The video index is optional. Profiles that only have legacy sheets lack video_files.
const openVideos = (profile: string): Database | undefined => {
  const database = openDatabase(join(profile, "chat-videos", "index.sqlite"));
  if (database?.query("SELECT 1 FROM sqlite_master WHERE name = 'video_files'").get()) return database;
  database?.close();
};

const preview = (videos: Database | undefined, id: string): string | undefined =>
  videos?.query<{ preview: string }, [string]>(videoPreviewSql).get(id)?.preview;

const threadColumns = (database: Database, names: readonly string[]): string => {
  const columns = new Set(database.query<{ name: string }, []>("PRAGMA table_info(threads)").all().map(({ name }) => name));
  return names.map(name => columns.has(name) ? name : `NULL AS ${name}`).join(", ");
};

interface ThreadProject {
  readonly id: string;
  readonly project_id: string | null;
}

export function* codexThreadProjects(profile: string): Generator<ThreadProject> {
  using state = openCodexState(profile);
  if (state) {
    const project = threadColumns(state, ["project_id"]);
    yield* state.query<ThreadProject, []>(`SELECT id, ${project} FROM threads`).iterate();
  }
}

const threadRows = (database: Database): Iterable<ThreadRow> => {
  const optionalColumns = [
    "name", "title", "rollout_path", "thread_source", "agent_path", "agent_nickname", "agent_role",
    "attached_thread_parent_id", "history_mode", "updated_at_ms", "updated_at",
  ];
  const projection = threadColumns(database, optionalColumns);
  return database.query<ThreadRow, []>(`SELECT id, source, ${projection} FROM threads`).iterate();
};

const parents = (database: Database): ReadonlyMap<string, string> => {
  const hasEdges = database.query("SELECT 1 FROM sqlite_master WHERE name = 'thread_spawn_edges'").get();
  const parentIds = new Map<string, string>();
  if (hasEdges) {
    const edges = database.query<{ parent_thread_id: string; child_thread_id: string }, []>(
      "SELECT parent_thread_id, child_thread_id FROM thread_spawn_edges",
    );
    for (const edge of edges.iterate()) {
      parentIds.set(edge.child_thread_id, edge.parent_thread_id);
    }
  }
  return parentIds;
};

const readJson = (path: string): unknown => {
  const data = optional(() => readFileSync(path, "utf8"));
  if (data !== undefined) {
    try {
      return JSON.parse(data) as unknown;
    } catch (cause) {
      throw new Error(`Invalid JSON at ${path}.`, { cause });
    }
  }
};

const discussions = (profile: string): ReadonlyMap<string, Discussion> => {
  const records = new Map<string, Discussion>();
  for (const value of list(readJson(discussionsPath(profile)))) {
    const { firstClientId, firstTurnId, forked, posted, question, sourceThreadId, threadId } = object(value);
    if (posted === true && typeof threadId === "string" && typeof firstClientId === "string" &&
      typeof question === "string" && typeof sourceThreadId === "string") {
      records.set(threadId, {
        firstClientId,
        firstTurnId: strings(firstTurnId)[0],
        forkedDiscussion: forked === true,
        parentThreadId: sourceThreadId,
        question,
      });
    }
  }
  return records;
};

const savedChat = (profile: string, threadId: string): Fields => {
  return object(readJson(ashtrayChatPath(profile, threadId)));
};

// Title lookup is optional. A missing thread or a busy database must leave the live work visible.
export const chatTitles = (profile: string, ids: ReadonlySet<string>): ReadonlyMap<string, string> => {
  const titles = new Map<string, string>();
  if (ids.size === 0) { return titles; }
  try {
    using state = openCodexState(profile);
    if (!state) { return titles; }
    using videos = openVideos(profile);
    const columns = threadColumns(state, ["name", "title", "thread_source"]);
    const query = state.query<Pick<ThreadRow, "name" | "title" | "thread_source">, [string]>(
      `SELECT ${columns} FROM threads WHERE id = ?`,
    );
    let savedDiscussions: ReadonlyMap<string, Discussion> | undefined;
    for (const id of ids) {
      const row = query.get(id);
      if (!row) { continue; }
      let title = row.name?.trim();
      if (!title) {
        try {
          const saved = savedChat(profile, id);
          if (row.thread_source === discussionSource) { savedDiscussions ??= discussions(profile); }
          const discussion = savedDiscussions?.get(id);
          const question = discussion && (discussion.question.trim().slice(0, previewLength).toWellFormed() || "Discussion");
          title = strings(object(saved.draft).name, object(saved.observation).name, question)[0];
        } catch {
          // The saved Codex title is still available.
        }
      }
      title ||= (preview(videos, id) ?? row.title)?.trim().slice(0, previewLength).toWellFormed();
      if (title) { titles.set(id, title); }
    }
  } catch {
    // Keep titles that were available before the read failed.
  }
  return titles;
};

const ashtrayPresentation = (profile: string, threadId: string): Pick<SearchThread, "implementationClientIds" | "hideStructuredFinals"> => {
  const saved = savedChat(profile, threadId);
  return {
    hideStructuredFinals: Object.hasOwn(saved, "draft"),
    implementationClientIds: new Set(strings(...list(saved.implementationClientIds))),
  };
};

const thread = (row: ThreadRow, parent: string | undefined, discussion: Discussion | undefined): SearchThread | undefined => {
  const source = row.source.startsWith("{") ? object(JSON.parse(row.source)) : {};
  const subagent = source.subagent ?? source.subAgent;
  const spawn = object(object(subagent).thread_spawn ?? object(subagent).threadSpawn);
  const parentThreadId = parent ?? strings(spawn.parent_thread_id, spawn.parentThreadId, row.attached_thread_parent_id)[0];
  const background = row.thread_source !== null && backgroundSources.has(row.thread_source);
  const isAgent = parent !== undefined || subagent !== undefined || row.thread_source === "subagent";
  if (!(isAgent || background || desktopSources.has(row.source)) || (row.thread_source === discussionSource && !discussion)) {
    return;
  }
  return {
    ...discussion,
    hideUserMessages: background,
    hideStructuredFinals: row.thread_source === "principia-ashtray-revision",
    id: row.id,
    kind: isAgent || background ? "activity" : "chat",
    parentThreadId: discussion?.parentThreadId ?? parentThreadId,
  };
};

const searchProjected = (database: Database, path: string, current: SearchThread, chatOnly: boolean, offer: Offer): void => {
  const select = "SELECT turn_id, item_id, created_at_ms, item_json FROM thread_items WHERE thread_id = ?";
  const filter = chatOnly ? " AND item_type IN ('userMessage', 'agentMessage', '')" : "";
  const items = database.query<ItemRow, [string]>(`${select}${filter} ORDER BY rollout_ordinal`);
  let visible = !current.forkedDiscussion;
  let implementationTurn: string | undefined;
  for (const item of items.iterate(current.id)) {
    const value: Fields = object(JSON.parse(item.item_json));
    visible ||= item.turn_id === current.firstTurnId || (current.firstClientId !== undefined && value.clientId === current.firstClientId);
    if (visible) {
      if (value.type === "userMessage" && typeof value.clientId === "string" && current.implementationClientIds?.has(value.clientId)) {
        implementationTurn = item.turn_id;
      }
      const record = itemRecord(value, current, {
        itemId: item.item_id,
        path,
        timestamp: item.created_at_ms,
        turnId: item.turn_id,
      }, implementationTurn === item.turn_id);
      if (record) {
        offer(record);
      }
    }
  }
};

export const searchCodex = async (profile: string, kinds: ReadonlySet<SearchKind>, offer: Offer): Promise<void> => {
  if (!kinds.has("chat") && !kinds.has("activity")) {
    return;
  }
  const codexHome = codexDirectory(profile);
  using state = openCodexState(profile);
  if (!state) {
    const mayHaveRollouts = optional(() => statSync(codexHome))?.isDirectory();
    const pattern = new Bun.Glob("{sessions,archived_sessions}/**/*.{jsonl,jsonl.zst}");
    if (mayHaveRollouts && !pattern.scanSync({ cwd: codexHome }).next().done) {
      throw new Error(`Missing Codex thread database at ${join(codexHome, stateFile)}.`);
    }
    return;
  }
  const historyPath = join(codexHome, historyFile);
  using history = openDatabase(historyPath);
  using videos = openVideos(profile);
  const files = videos?.query<VideoReference, [string, string]>(videoFileEntriesSql);
  const videoThreads = new Set(videos?.query<{ threadId: string }, []>("SELECT DISTINCT threadId FROM messages").all().map(row => row.threadId));
  const parentIds = parents(state);
  const savedDiscussions = discussions(profile);
  const filteredOffer: Offer = record => {
    if (kinds.has(record.kind)) {
      offer(record);
    }
  };
  for (const row of threadRows(state)) {
    const discussion = savedDiscussions.get(row.id);
    const current = thread(row, parentIds.get(row.id), discussion);
    if (!current || (current.kind === "activity" && !kinds.has("activity"))) {
      continue;
    }
    const timestamp = row.updated_at_ms ?? (row.updated_at ?? 0) * millisecondsPerSecond;
    const media = videoThreads.has(row.id) ? videos : undefined;
    const fields = current.kind === "chat"
      ? strings(row.name, discussion?.question ?? preview(media, row.id) ?? row.title)
      : strings(row.agent_path, row.agent_nickname, row.agent_role, row.thread_source);
    if (fields.length > 0) {
      filteredOffer({ fields, id: row.id, kind: current.kind, parentThreadId: current.parentThreadId, path: join(codexHome, stateFile), threadId: row.id, timestamp });
    }
    const presentation: SearchThread = current.kind === "chat" && kinds.has("chat")
      ? { ...current, ...ashtrayPresentation(profile, row.id), videos: media && files && (clientId => files.all(row.id, clientId)) }
      : current;
    if (row.history_mode === "paginated") {
      if (!history) {
        if (row.rollout_path) {
          throw new Error(`Missing Codex history database at ${historyPath}.`);
        }
        continue;
      }
      searchProjected(history, historyPath, presentation, !kinds.has("activity"), filteredOffer);
    } else if (row.rollout_path) {
      await searchLegacy(profile, row.rollout_path, presentation, timestamp, filteredOffer);
    }
  }
};
