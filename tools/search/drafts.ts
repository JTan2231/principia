import {
  ashtrayChatsDirectory, ashtrayDirectory, ashtrayScope, ashtrayScopePattern, digest, digestLength,
  discussionsPath, namePattern, profileFile, savedDigest, savedFile, threadDigest,
} from "../../src/profile/locations";
import { withRegularFile } from "../../src/filesystem/read";
import { opendir } from "node:fs/promises";
import { basename, join } from "node:path";
import { codexThreadProjects } from "./codex";
import type { SearchRecord } from "./search";

const draftName = new RegExp(namePattern, "u");

type JsonObject = Readonly<Record<string, unknown>>;
type Offer = (record: SearchRecord) => void;
type ThreadDigests = Map<string, { readonly id?: string; readonly scope: string }>;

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

async function* storedDrafts(profile: string) {
  const directory = ashtrayDirectory(profile);
  const entries = await optionalFile(opendir(directory));
  if (!entries) {
    return;
  }
  for await (const entry of entries) {
    if (!entry.isDirectory() || !ashtrayScopePattern.test(entry.name)) {
      continue;
    }
    const store = join(directory, entry.name);
    for await (const filename of filenames(store, savedFile)) {
      yield { scope: entry.name, name: basename(filename, ".json"), path: join(store, filename) };
    }
  }
}

const threadDigests = (profile: string): ThreadDigests => {
  const threads: ThreadDigests = new Map();
  for (const { id, project_id } of codexThreadProjects(profile)) {
    threads.set(threadDigest(id), { id, scope: ashtrayScope(project_id) });
  }
  return threads;
};

const discussionDrafts = async (profile: string, threads: ThreadDigests): Promise<ReadonlyMap<string, string>> => {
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
    const source = threads.get(threadDigest(record.sourceThreadId));
    const discussion = typeof record.threadId === "string" ? threads.get(threadDigest(record.threadId)) : undefined;
    const scope = source?.scope ?? discussion?.scope ?? ashtrayScope();
    sourceThreads.set(`${scope}/${record.draftName}`, record.sourceThreadId);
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
    const { draft, draftSource, projectId } = saved;
    if (draft === null || saved.type === "ashtray-observation") {
      continue;
    }
    if (!isObject(draft) || !isName(draft.name)) {
      throw invalidFormat(file.path);
    }
    if (projectId !== undefined && projectId !== null && typeof projectId !== "string") {
      throw invalidFormat(file.path);
    }
    const ownerDigest = filename.slice(0, digestLength);
    const candidate = threads.get(ownerDigest);
    const owner = candidate?.id && filename === `${digest(candidate.id)}.json` ? candidate : undefined;
    const threadId = isObject(draftSource) && typeof draftSource.threadId === "string" ? draftSource.threadId : owner?.id;
    const turnId = isObject(draftSource) && typeof draftSource.turnId === "string" ? draftSource.turnId : undefined;
    const source = threadId ? threads.get(threadDigest(threadId)) : undefined;
    const scope = projectId === undefined ? owner?.scope ?? source?.scope ?? ashtrayScope() : ashtrayScope(projectId);
    // The metadata file still links the originating thread's digest if its ID is unavailable.
    threads.set(ownerDigest, { id: owner?.id, scope });
    const key = `${scope}/${draft.name}`;
    if (names.has(key)) {
      continue;
    }
    offer(draftRecord(draft.name, draft, file, threadId, turnId));
    names.add(key);
  }
  return names;
};

const searchDrafts = async (profile: string, offer: Offer): Promise<void> => {
  const threads = threadDigests(profile);
  const current = await currentDrafts(profile, threads, offer);
  const discussed = await discussionDrafts(profile, threads);
  if (threads.size === 0 && discussed.size === 0) {
    return;
  }
  for await (const { scope, name, path } of storedDrafts(profile)) {
    const key = `${scope}/${name}`;
    if (current.has(key)) {
      continue;
    }
    const suffix = savedDigest.exec(name)?.[1];
    const source = suffix ? threads.get(suffix) : undefined;
    const threadId = (source?.scope === scope ? source.id : undefined) ?? discussed.get(key);
    if (threadId === undefined && source?.scope !== scope) {
      continue;
    }
    const file = await readJson(path);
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
