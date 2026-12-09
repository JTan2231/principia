import { attemptId, attemptPaths } from "./saved-records";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";
import { readFile, readdir, realpath } from "node:fs/promises";
import type { ActivityOrigins } from "./managed-dashboard";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import { createHash } from "node:crypto";
import { isDefined } from "#src/shared/optional";
import { message } from "./managed-attempt";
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
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!isJsonObject(value) || typeof value.root !== "string" || !nodePath.isAbsolute(value.root) ||
      !Array.isArray(value.jobs) || !value.jobs.every((id: unknown) => typeof id === "string")) {
    throw new Error("Invalid saved job ownership record.");
  }
  return { jobs: value.jobs, root: value.root };
};

const configRoot = async (path: string): Promise<string> => {
  const value: unknown = JSON.parse(await readFile(path, "utf8"));
  if (!isJsonObject(value) || typeof value.state !== "string" || !nodePath.isAbsolute(value.state)) {
    throw new Error("The saved submission has no queue state root.");
  }
  const root = value.state;
  return realpath(root).catch(() => root);
};

// A managed attempt can follow another operator's shared release retry.
const submittedJob = ({ status }: DeepReadonly<Attempt>): string | undefined =>
  (status.previousJobs?.[0] ?? status.job)?.id;

const legacyReceipt = async (directory: string, record: DeepReadonly<Attempt>, job: string): Promise<Receipt> => {
  const { config, observer } = attemptPaths(directory, record.status.clientId);
  const root = await configRoot(config).catch(async () => configRoot(observer));
  return { jobs: [job], root };
};

const retainOwnership = async (directory: string, record: DeepReadonly<Attempt>): Promise<void> => {
  const job = submittedJob(record);
  if (isDefined(job)) {
    const path = nodePath.join(directory, "ownership", record.status.clientId);
    try {
      await readReceipt(path);
    } catch (error) {
      if (!isMissingFile(error)) { throw error; }
      await writePrivateJson(path, await legacyReceipt(directory, record, job));
    }
  }
};

const recordDeletedThread = async (directory: string, id: string): Promise<void> => {
  const name = createHash("sha256").update(id).digest("hex");
  await writePrivateJson(nodePath.join(directory, "deleted-threads", name), id);
};

const deletedId = async (path: string): Promise<string> => {
  const id: unknown = JSON.parse(await readFile(path, "utf8"));
  if (typeof id !== "string") { throw new TypeError("Invalid deleted chat ID."); }
  return id;
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Collect each readable deletion independently.
const appendDeleted = async (directory: string, result: Readonly<ActivityOrigins>): Promise<void> => {
  const path = nodePath.join(directory, "deleted-threads");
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
  directory: string, id: string, record?: DeepReadonly<Attempt>,
): Promise<Receipt | undefined> => {
  try {
    return await readReceipt(nodePath.join(directory, "ownership", id));
  } catch (error) {
    if (!isMissingFile(error)) { throw error; }
  }
  const job = record && submittedJob(record);
  if (record && isDefined(job)) {
    return legacyReceipt(directory, record, job);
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
  directory: string, result: Readonly<ActivityOrigins>, { id, record }: Submission,
): Promise<void> => {
  try {
    const receipt = await observeReceipt(directory, id, record);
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
  directory: string, records: readonly DeepReadonly<Attempt>[], deleted: readonly string[],
): Promise<ActivityOrigins> => {
  const result: ActivityOrigins = { deletedThreads: new Set(deleted), errors: [], receipts: new Map() };
  const current = new Map(records.map(record => [record.status.clientId, record]));
  const [files] = await Promise.all([
    listFiles(nodePath.join(directory, "ownership")).catch((error: unknown) => { result.errors.push(message(error)); return []; }),
    appendDeleted(directory, result).catch((error: unknown) => { result.errors.push(message(error)); }),
  ]);
  const ids = new Set([...files.filter(name => attemptId.test(name)), ...current.keys()]);
  await Promise.all([...ids].map(async id => appendReceipt(directory, result, { id, record: current.get(id) })));
  return result;
};

export { activityOrigins, recordDeletedThread, retainOwnership };
