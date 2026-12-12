import {
  ashtrayChatsDirectory, ashtrayDirectory, digest, digestLength, discussionsPath, namePattern, profileFile, savedDigest, savedFile, threadDigest,
} from "../../src/profile/locations";
import { withRegularFile } from "../../src/filesystem/read";
import { opendir } from "node:fs/promises";
import { basename, join } from "node:path";
import { codexThreadIds } from "./codex";
import type { SearchRecord } from "./search";

const draftName = new RegExp(namePattern, "u");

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

const readJson = async (path: string): Promise<JsonFile | undefined> =>
  optionalFile(withRegularFile(path, async (file, stat) => {
    const text = await file.readFile("utf8");
    try {
      const value: unknown = JSON.parse(text);
      return { path, timestamp: stat.mtimeMs, value };
    } catch (cause) {
      throw new Error(`Invalid JSON at ${path}.`, { cause });
    }
  }));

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

const threadDigests = (profile: string): ThreadDigests => {
  const threads: ThreadDigests = new Map();
  for (const id of codexThreadIds(profile)) {
    threads.set(threadDigest(id), id);
  }
  return threads;
};

const discussionDrafts = async (profile: string): Promise<ReadonlyMap<string, string>> => {
  const discussions = await readJson(discussionsPath(profile));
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
  const directory = ashtrayChatsDirectory(profile);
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
  const directory = ashtrayDirectory();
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
