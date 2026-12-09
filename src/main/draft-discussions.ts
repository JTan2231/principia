import type { DiscussionRecord, DraftDiscussionStorage } from "#src/codex/draft-discussion";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

const validRecord = (value: unknown): value is DiscussionRecord =>
  isJsonObject(value) &&
  typeof value.threadId === "string" &&
  typeof value.sourceThreadId === "string" &&
  typeof value.draftName === "string" &&
  typeof value.firstClientId === "string" &&
  typeof value.question === "string" &&
  typeof value.posted === "boolean" &&
    (!isDefined(value.type) || value.type === "ashtray-observation") &&
  (!isDefined(value.forked) || typeof value.forked === "boolean") &&
  (!isDefined(value.firstTurnId) || typeof value.firstTurnId === "string") &&
  typeof value.createdAt === "number" &&
  typeof value.imageCount === "number" &&
  Number.isSafeInteger(value.imageCount) &&
  value.imageCount >= 0;

const readRecords = async (path: string): Promise<readonly DiscussionRecord[]> => {
  try {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(value) || !value.every((entry: unknown) => validRecord(entry))) {
      throw new Error("The saved Ashtray discussions have an invalid format.");
    }
    return value;
  } catch (error) {
    if (isMissingFile(error)) {
      return [];
    }
    throw error;
  }
};

const settleWrite = async (write: Readonly<PromiseLike<void>>): Promise<void> => {
  try {
    await write;
  } catch {
    // The caller receives the failure. The next write can continue.
  }
};

const withoutRecord = (records: readonly DiscussionRecord[], threadId: string): readonly DiscussionRecord[] => {
  const remaining = records.filter((record) => record.threadId !== threadId);
  if (remaining.length === records.length) {
    return records;
  }
  return remaining;
};

const postedRecords = (
  records: readonly DiscussionRecord[],
  threadId: string,
  firstTurnId: string,
): readonly DiscussionRecord[] => {
  const record = records.find((item) => item.threadId === threadId);
  if (!record || record.posted) {
    return records;
  }
  return records.map((item) => {
    if (item === record) {
      return { ...record, firstTurnId, posted: true };
    }
    return item;
  });
};

const loadRecords = async (path: string, onFailure: () => void): Promise<readonly DiscussionRecord[]> => {
  try {
    return await readRecords(path);
  } catch (error) {
    onFailure();
    throw error;
  }
};

const draftDiscussions = (dataDirectory: string): DraftDiscussionStorage => {
  const path = nodePath.join(dataDirectory, "draft-discussions.json");
  const cache: { records?: Promise<readonly DiscussionRecord[]> } = {};
  let pending = Promise.resolve();
  const records = async (): Promise<readonly DiscussionRecord[]> => {
    cache.records ??= loadRecords(path, () => { delete cache.records; });
    return cache.records;
  };
  const writeAfter = async (
    previousWrite: Readonly<PromiseLike<void>>,
    update: (previous: readonly DiscussionRecord[]) => readonly DiscussionRecord[],
  ): Promise<void> => {
    await previousWrite;
    const previous = await records();
    const updated = update(previous);
    if (updated !== previous) {
      await writePrivateJson(path, updated);
      cache.records = Promise.resolve(updated);
    }
  };
  const change = async (update: (previous: readonly DiscussionRecord[]) => readonly DiscussionRecord[]): Promise<void> => {
    const write = writeAfter(pending, update);
    pending = settleWrite(write);
    return write;
  };
  return {
    async list(sourceThreadId): Promise<readonly DiscussionRecord[]> {
      const saved = await records();
      return saved.filter((record) => record.sourceThreadId === sourceThreadId);
    },
    async markPosted(threadId, turnId): Promise<void> {
      await change((previous) => postedRecords(previous, threadId, turnId));
    },
    async read(threadId): Promise<DiscussionRecord | undefined> {
      const saved = await records();
      return saved.find((record) => record.threadId === threadId);
    },
    async remove(threadId): Promise<void> {
      await change((previous) => withoutRecord(previous, threadId));
    },
    async write(record): Promise<void> {
      await change((previous) => [...withoutRecord(previous, record.threadId), record]);
    },
  };
};

export { draftDiscussions };
