import { commonDirectory, projectQueueConfigs, projectRepository } from "./telete-project";
import { jobIdField, jobIdentity, queueCommand } from "./telete-status";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectFolder } from "#src/shared/rpc";
import type { TeleteQueue } from "./telete-status";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { readConfig } from "./telete-config";
import { stat } from "node:fs/promises";

interface TeleteDashboardCandidate {
  readonly common: string;
  readonly repository: string;
  readonly open: () => Promise<TeleteQueue>;
}

interface RawTeleteDashboardJob {
  readonly id: string;
  readonly phase: string;
  readonly retryOf?: string;
}

interface QueueJobs {
  readonly active?: RawTeleteDashboardJob;
  readonly queued: RawTeleteDashboardJob[];
  readonly retryParents?: ReadonlyMap<string, string>;
}

interface RawTeleteDashboardQueue extends QueueJobs {
  readonly id: string;
  readonly repository: string;
  readonly error?: string;
}

const queueJob = (value: unknown): RawTeleteDashboardJob => {
  if (!isJsonObject(value)) {
    throw new Error("Telete returned an invalid job record.");
  }
  return { ...jobIdentity(value), retryOf: jobIdField(value.retry_of) };
};

const retryLinks = (records: readonly unknown[]): Map<string, string> => {
  const parents = new Map<string, string>();
  for (const record of records) {
    if (isJsonObject(record)) {
      const id = jobIdField(record.id);
      const parent = jobIdField(record.retry_of);
      if (isDefined(id) && isDefined(parent)) {
        parents.set(id, parent);
      }
    }
  }
  return parents;
};

const retainedRetryLinks = (completions: unknown, failure: unknown): Map<string, string> => {
  if (Array.isArray(completions)) {
    const records: readonly unknown[] = completions;
    return retryLinks([failure, ...records]);
  }
  return retryLinks([failure]);
};

const readQueueJobs = async (queue: Readonly<TeleteQueue>): Promise<QueueJobs> => {
  const { value: { active, completions, failure, queue: queued } } = await queueCommand(queue, ["status"]);
  if (!Array.isArray(queued)) {
    throw new TypeError("Telete returned an invalid queue record.");
  }
  const jobs = queued.map((value: unknown) => queueJob(value));
  const retryParents = retainedRetryLinks(completions, failure);
  if (active === null) {
    return { queued: jobs, retryParents };
  }
  return { active: queueJob(active), queued: jobs, retryParents };
};

const errorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return fallback;
};

const openConfig = async (config: string, common: string, binary: () => Promise<string>): Promise<TeleteQueue> => {
  await readConfig(config, common);
  return { binary: await binary(), config };
};

const unavailableCandidate = (
  location: Readonly<Pick<TeleteDashboardCandidate, "common" | "repository">>,
  error: unknown,
): TeleteDashboardCandidate => ({
  ...location,
  // oxlint-disable-next-line typescript/require-await -- Keep discovery failures on the same queue read path.
  open: async (): Promise<TeleteQueue> => {
    throw new Error(errorMessage(error, "Could not inspect the project for Telete queues."));
  },
});

const projectCandidates = async (path: string, binary: () => Promise<string>): Promise<TeleteDashboardCandidate[]> => {
  const location = { common: path, repository: path };
  try {
    await stat(path);
    const root = await projectRepository(path);
    if (!isDefined(root)) {
      return [];
    }
    Object.assign(location, { common: await commonDirectory(root), repository: root });
    const configs = await projectQueueConfigs(root);
    return configs.map((config) => ({
      common: location.common,
      open: async () => openConfig(config, location.common, binary),
      repository: location.repository,
    }));
  } catch (error) {
    return [unavailableCandidate(location, error)];
  }
};

const commandStopped = (error: unknown): boolean => {
  if (error instanceof Error && error.cause instanceof Error && "killed" in error.cause) {
    return error.cause.killed === true;
  }
  return false;
};

const readQueue = async (id: string, candidates: readonly TeleteDashboardCandidate[]): Promise<RawTeleteDashboardQueue> => {
  const [{ repository }] = candidates;
  let failure = "Could not read the Telete queue.";
  for (const candidate of candidates) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- The next config is needed only if this one fails.
      return { ...await readQueueJobs(await candidate.open()), id, repository };
    } catch (error) {
      failure = errorMessage(error, failure);
      if (commandStopped(error)) {
        break;
      }
    }
  }
  return { error: failure, id, queued: [], repository };
};

const readTeleteDashboardQueues = async (
  projects: readonly DeepReadonly<ProjectFolder>[] | undefined,
  saved: readonly TeleteDashboardCandidate[],
  binary: () => Promise<string>,
): Promise<RawTeleteDashboardQueue[]> => {
  const runtime: { ready?: Promise<string> } = {};
  const getBinary = async (): Promise<string> => {
    runtime.ready ??= binary();
    return runtime.ready;
  };
  const registered = await Promise.all((projects ?? []).map(async ({ path }) => projectCandidates(path, getBinary)));
  const candidates = Map.groupBy([...registered.flat(), ...saved], ({ common }) => common);
  return Promise.all([...candidates].map(async ([id, group]: readonly [string, readonly TeleteDashboardCandidate[]]) => readQueue(id, group)));
};

export { readTeleteDashboardQueues, type RawTeleteDashboardJob, type RawTeleteDashboardQueue, type TeleteDashboardCandidate };
