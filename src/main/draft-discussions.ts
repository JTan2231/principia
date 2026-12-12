import type { DiscussionRecord, DraftDiscussionStorage } from "#src/codex/draft-discussion";
import { isJsonObject, isMissingFile, readPrivateJson, writePrivateJson } from "./private-json";
import { FileSequence } from "#src/filesystem/sequence";
import { discussionsPath } from "#src/profile/locations";
import { isDefined } from "#src/shared/optional";
import { isDeleted } from "./chat-lifetime";
import { withLock } from "#src/filesystem/lock";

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
    const value = await readPrivateJson(path);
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

const draftDiscussions = (profile: string): DraftDiscussionStorage => {
  const path = discussionsPath(profile);
  const writes = new FileSequence();
  const records = async (): Promise<readonly DiscussionRecord[]> => {
    await writes.flush(path);
    return readRecords(path);
  };
  const change = async (
    update: (previous: readonly DiscussionRecord[]) => readonly DiscussionRecord[],
    added?: DiscussionRecord,
  ): Promise<void> => writes.run(path, async () => withLock(path, async () => {
    if (added && (await isDeleted(profile, added.threadId) || await isDeleted(profile, added.sourceThreadId))) {
      throw new Error("The discussion or its source chat was deleted.");
    }
    const previous = await readRecords(path);
    const updated = update(previous);
    if (updated !== previous) {
      await writePrivateJson(path, updated);
    }
  }));

  return {
    close: writes.close,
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
      await change((previous) => [...withoutRecord(previous, record.threadId), record], record);
    },
  };
};

export { draftDiscussions };
