import { attemptId, message } from "./managed-attempt";
import { isJsonObject, isMissingFile, readPrivateJson, writePrivateJsonOnce } from "./private-json";
import { readdir, realpath } from "node:fs/promises";
import type { ActivityOrigins } from "./managed-dashboard";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedStore } from "./managed-store";
import { deletedThreadsDirectory } from "./chat-lifetime";
import { isDefined } from "#src/shared/optional";
import { managedDirectory } from "#src/profile/locations";
import nodePath from "node:path";

interface Receipt {
  readonly root: string;
  readonly jobs: readonly string[];
}

const listFiles = async (directory: string): Promise<string[]> => {
  try {
    return await readdir(directory);
  } catch (error) {
    if (isMissingFile(error)) { return []; }
    throw error;
  }
};

const readReceipt = async (path: string): Promise<Receipt> => {
  const value = await readPrivateJson(path);
  if (!isJsonObject(value) || typeof value.root !== "string" || !nodePath.isAbsolute(value.root) ||
      !Array.isArray(value.jobs) || !value.jobs.every((id: unknown) => typeof id === "string")) {
    throw new Error("Invalid saved job ownership record.");
  }
  return { jobs: value.jobs, root: value.root };
};

type Source = Readonly<Pick<ManagedStore, "profile" | "stateRoot">>;

const receipts = (store: Source): string => nodePath.join(managedDirectory(store.profile), "ownership");

// A managed attempt can follow another operator's shared release retry.
const submittedJob = ({ status }: DeepReadonly<Attempt>): string | undefined =>
  (status.previousJobs?.[0] ?? status.job)?.id;

const legacyReceipt = async (store: Source, record: DeepReadonly<Attempt>, job: string): Promise<Receipt> => {
  const state = await store.stateRoot(record.status.clientId);
  return { jobs: [job], root: await realpath(state).catch(() => state) };
};

const retainOwnership = async (store: Source, record: DeepReadonly<Attempt>): Promise<void> => {
  const job = submittedJob(record);
  if (isDefined(job)) {
    const path = nodePath.join(receipts(store), record.status.clientId);
    const receipt = await readReceipt(path).catch(async (error: unknown) => {
      if (!isMissingFile(error)) { throw error; }
      await writePrivateJsonOnce(path, await legacyReceipt(store, record, job));
      return readReceipt(path);
    });
    if (!receipt.jobs.includes(job)) { throw new Error("The saved ownership record identifies a different job."); }
  }
};

const deletedId = async (path: string): Promise<string> => {
  const id = await readPrivateJson(path);
  if (typeof id !== "string") { throw new TypeError("Invalid deleted chat ID."); }
  return id;
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Collect each readable deletion independently.
const appendDeleted = async (profile: string, result: Readonly<ActivityOrigins>): Promise<void> => {
  const path = deletedThreadsDirectory(profile);
  const files = await listFiles(path);
  await Promise.all(files.filter(name => !name.endsWith(".tmp")).map(async name => {
    try {
      result.deletedThreads.add(await deletedId(nodePath.join(path, name)));
    } catch (error) {
      result.errors.push(message(error));
    }
  }));
};

const observeReceipt = async (
  store: Source, id: string, record?: DeepReadonly<Attempt>,
): Promise<Receipt | undefined> => {
  try {
    return await readReceipt(nodePath.join(receipts(store), id));
  } catch (error) {
    if (!isMissingFile(error)) { throw error; }
  }
  const job = record && submittedJob(record);
  if (record && isDefined(job)) {
    return legacyReceipt(store, record, job);
  }
  // oxlint-disable-next-line eslint/no-undefined -- A managed implementation can have no admission receipt.
  return undefined;
};

interface Submission {
  readonly id: string;
  readonly record?: DeepReadonly<Attempt>;
}

const appendReceipt = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Collect each readable receipt independently.
  store: Source, result: Readonly<ActivityOrigins>, { id, record }: Submission,
): Promise<void> => {
  try {
    const receipt = await observeReceipt(store, id, record);
    if (receipt) {
      const jobs = result.receipts.get(receipt.root) ?? new Map<string, string | undefined>();
      for (const job of receipt.jobs) {
        if (isDefined(record) || !jobs.has(job)) { jobs.set(job, record?.status.threadId); }
      }
      result.receipts.set(receipt.root, jobs);
    }
  } catch (error) {
    result.errors.push(`CI submission ${id}: ${message(error)}`);
  }
};

const activityOrigins = async (
  store: Source, records: readonly DeepReadonly<Attempt>[], deleted: readonly string[],
): Promise<ActivityOrigins> => {
  const result: ActivityOrigins = { deletedThreads: new Set(deleted), errors: [], receipts: new Map() };
  const current = new Map(records.map(record => [record.status.clientId, record]));
  const [files] = await Promise.all([
    listFiles(receipts(store)).catch((error: unknown) => { result.errors.push(message(error)); return []; }),
    appendDeleted(store.profile, result).catch((error: unknown) => { result.errors.push(message(error)); }),
  ]);
  const ids = new Set([...files.filter(name => attemptId.test(name)), ...current.keys()]);
  await Promise.all([...ids].map(async id => appendReceipt(store, result, { id, record: current.get(id) })));
  return result;
};

export { activityOrigins, retainOwnership };
