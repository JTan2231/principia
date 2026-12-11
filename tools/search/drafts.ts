import { createHash } from "node:crypto";
import { open, opendir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { openCodexState } from "./codex";
import type { SearchRecord } from "./search";

const draftName = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const profileFile = /^[a-f0-9]{64}\.json$/u;
const savedFile = /^[a-z0-9][a-z0-9_-]{0,63}\.json$/u;
const savedDigest = /^principia-[a-z0-9][a-z0-9_-]{0,36}-([a-f0-9]{16})$/u;
const digestLength = 16;

type JsonObject = Readonly<Record<string, unknown>>;
type Offer = (record: SearchRecord) => void;
type ThreadDigests = Map<string, string | undefined>;

interface JsonFile {
  readonly path: string;
  readonly timestamp: number;
  readonly value: unknown;
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isName = (value: unknown): value is string => typeof value === "string" && draftName.test(value);

const isStringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string");

const optionalFile = async <Value>(operation: Promise<Value>): Promise<Value | undefined> => {
  try {
    return await operation;
  } catch (error) {
    if (isObject(error) && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
};

const invalidFormat = (path: string): Error => new Error(`Invalid Ashtray record at ${path}.`);

const readJson = async (path: string): Promise<JsonFile | undefined> => {
  const file = await optionalFile(open(path, "r"));
  if (!file) {
    return;
  }
  try {
    const [text, stat] = await Promise.all([file.readFile("utf8"), file.stat()]);
    try {
      const value: unknown = JSON.parse(text);
      return { path, timestamp: stat.mtimeMs, value };
    } catch (cause) {
      throw new Error(`Invalid JSON at ${path}.`, { cause });
    }
  } finally {
    await file.close();
  }
};

async function* filenames(directory: string, pattern: RegExp): AsyncGenerator<string> {
  const entries = await optionalFile(opendir(directory));
  if (entries) {
    for await (const entry of entries) {
      if (entry.isFile() && pattern.test(entry.name)) {
        yield entry.name;
      }
    }
  }
}

const digest = (threadId: string): string => createHash("sha256").update(threadId).digest("hex");

const threadDigests = (profile: string): ThreadDigests => {
  const threads: ThreadDigests = new Map();
  using state = openCodexState(profile);
  if (state) {
    for (const { id } of state.query<{ id: string }, []>("SELECT id FROM threads").iterate()) {
      threads.set(digest(id).slice(0, digestLength), id);
    }
  }
  return threads;
};

const discussionDrafts = async (profile: string): Promise<ReadonlyMap<string, string>> => {
  const discussions = await readJson(join(profile, "draft-discussions.json"));
  const sourceThreads = new Map<string, string>();
  if (!discussions) {
    return sourceThreads;
  }
  if (!Array.isArray(discussions.value)) {
    throw invalidFormat(discussions.path);
  }
  for (const record of discussions.value as readonly unknown[]) {
    if (!isObject(record)) {
      throw invalidFormat(discussions.path);
    }
    if (record.type === "ashtray-observation") {
      continue;
    }
    if (!isName(record.draftName) || typeof record.sourceThreadId !== "string") {
      throw invalidFormat(discussions.path);
    }
    sourceThreads.set(record.draftName, record.sourceThreadId);
  }
  return sourceThreads;
};

const draftFields = (name: string, draft: JsonObject, path: string): string[] => {
  const { systems, layers = ["main"], changes } = draft;
  if (!isStringList(systems) || !isStringList(layers) || !Array.isArray(changes)) {
    throw invalidFormat(path);
  }
  const fields = [name, ...systems, ...layers];
  for (const change of changes as readonly unknown[]) {
    if (!isObject(change) || typeof change.text !== "string") {
      throw invalidFormat(path);
    }
    const { references = "" } = change;
    if (typeof references !== "string") {
      throw invalidFormat(path);
    }
    fields.push(change.text, references);
  }
  return fields;
};

const draftRecord = (
  name: string,
  draft: JsonObject,
  file: JsonFile,
  threadId?: string,
  turnId?: string,
): SearchRecord => ({
  kind: "draft",
  id: name,
  draftName: name,
  path: file.path,
  timestamp: file.timestamp,
  threadId,
  turnId,
  fields: draftFields(name, draft, file.path),
});

const currentDrafts = async (
  profile: string,
  threads: ThreadDigests,
  offer: Offer,
): Promise<ReadonlySet<string>> => {
  const directory = join(profile, "ashtray-chats");
  const names = new Set<string>();
  for await (const filename of filenames(directory, profileFile)) {
    const file = await readJson(join(directory, filename));
    if (!file || file.value === null) {
      continue;
    }
    const saved = file.value;
    if (!isObject(saved)) {
      throw invalidFormat(file.path);
    }
    const { draft, draftSource } = saved;
    if (draft === null || saved.type === "ashtray-observation") {
      continue;
    }
    if (!isObject(draft) || !isName(draft.name)) {
      throw invalidFormat(file.path);
    }
    if (names.has(draft.name)) {
      continue;
    }
    const ownerDigest = filename.slice(0, digestLength);
    const ownerCandidate = threads.get(ownerDigest);
    const owner = ownerCandidate && filename === `${digest(ownerCandidate)}.json` ? ownerCandidate : undefined;
    // The metadata file still links the originating thread's digest if its ID is unavailable.
    if (!threads.has(ownerDigest)) {
      threads.set(ownerDigest, undefined);
    }
    const threadId = isObject(draftSource) && typeof draftSource.threadId === "string" ? draftSource.threadId : owner;
    const turnId = isObject(draftSource) && typeof draftSource.turnId === "string" ? draftSource.turnId : undefined;
    offer(draftRecord(draft.name, draft, file, threadId, turnId));
    names.add(draft.name);
  }
  return names;
};

const searchDrafts = async (profile: string, offer: Offer): Promise<void> => {
  const threads = threadDigests(profile);
  const current = await currentDrafts(profile, threads, offer);
  const discussed = await discussionDrafts(profile);
  if (threads.size === 0 && discussed.size === 0) {
    return;
  }
  const directory = join(homedir(), ".ashtray");
  for await (const filename of filenames(directory, savedFile)) {
    const name = basename(filename, ".json");
    if (current.has(name)) {
      continue;
    }
    const key = savedDigest.exec(name)?.[1];
    const threadId = (key ? threads.get(key) : undefined) ?? discussed.get(name);
    if (threadId === undefined && !(key && threads.has(key))) {
      continue;
    }
    const file = await readJson(join(directory, filename));
    if (!file) {
      continue;
    }
    if (!isObject(file.value)) {
      throw invalidFormat(file.path);
    }
    offer(draftRecord(name, file.value, file, threadId));
  }
};

export { searchDrafts };
