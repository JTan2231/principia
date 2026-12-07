import { commonDirectory, projectQueueConfigs, projectRepository } from "./telete-project";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectFolder } from "#src/shared/rpc";
import { isDefined } from "#src/shared/optional";
import { message } from "./managed-attempt";
import { readConfig } from "./telete-config";
import { stat } from "node:fs/promises";

const seedConcurrency = 4;

interface ActivitySeed {
  readonly common: string;
  readonly config: string;
  readonly repository: string;
}

interface ActivitySeedError {
  readonly path: string;
  readonly error: string;
  readonly common?: string;
}

interface ActivitySeeds {
  readonly candidates: ActivitySeed[];
  readonly errors: ActivitySeedError[];
}

interface SeedLookup {
  readonly path: string;
  readonly common?: string;
  readonly read: () => Promise<ActivitySeeds>;
}

type SavedConfig = (record: DeepReadonly<Attempt>) => Promise<string>;
type ActivityOrigins = Map<string, Map<string, string>>;
type JobLinks = Pick<ReadonlyMap<string, string>, "get">;

const mergeSeeds = (results: readonly DeepReadonly<ActivitySeeds>[]): ActivitySeeds => ({
  candidates: results.flatMap(({ candidates }) => candidates),
  errors: results.flatMap(({ errors }) => errors),
});

const readSeed = async ({ path, common, read }: SeedLookup): Promise<ActivitySeeds> => {
  try {
    return await read();
  } catch (error) {
    return { candidates: [], errors: [{ common, error: message(error), path }] };
  }
};

const readSeeds = async (lookups: readonly SeedLookup[]): Promise<ActivitySeeds> => {
  const results: ActivitySeeds[] = [];
  for (let offset = 0; offset < lookups.length; offset += seedConcurrency) {
    // oxlint-disable-next-line no-await-in-loop -- Bound concurrent project and config inspections.
    const batch = await Promise.all(lookups.slice(offset, offset + seedConcurrency).map(async (lookup) => readSeed(lookup)));
    results.push(...batch);
  }
  return mergeSeeds(results);
};

const projectSeeds = async (path: string): Promise<ActivitySeeds> => {
  await stat(path);
  const repository = await projectRepository(path);
  if (!isDefined(repository)) {
    return { candidates: [], errors: [] };
  }
  const common = await commonDirectory(repository);
  return readSeed({
    common,
    path: repository,
    read: async () => {
      const configs = await projectQueueConfigs(repository);
      return mergeSeeds(await Promise.all(configs.map(async (config) => readSeed({
        common,
        path: config,
        read: async () => {
          await readConfig(config, common);
          return { candidates: [{ common, config, repository }], errors: [] };
        },
      }))));
    },
  });
};

const readProjectSeeds = async (projects: readonly DeepReadonly<ProjectFolder>[]): Promise<ActivitySeeds> => {
  const paths = new Set(projects.map(({ path }) => path));
  return readSeeds([...paths].map((path) => ({ path, read: async () => projectSeeds(path) })));
};

const readSavedSeeds = async (
  records: readonly DeepReadonly<Attempt>[],
  configFor: SavedConfig,
): Promise<ActivitySeeds> => readSeeds(records.map((record) => ({
  common: record.common,
  path: record.primary,
  read: async () => ({
    candidates: [{ common: record.common, config: await configFor(record), repository: record.primary }],
    errors: [],
  }),
})));

const recordJobIds = ({ status }: DeepReadonly<Attempt>): string[] => {
  const ids = (status.previousJobs ?? []).map(({ id }) => id);
  if (status.job) {
    ids.push(status.job.id);
  }
  return ids;
};

const activityRecordKey = (record: DeepReadonly<Attempt>): string =>
  JSON.stringify([record.common, record.prepared === true, ...recordJobIds(record)]);

const activityOrigins = (records: readonly DeepReadonly<Attempt>[]): ActivityOrigins => {
  const grouped = Map.groupBy(records, ({ common }) => common);
  return new Map([...grouped].map(([common, attempts]: readonly [string, readonly DeepReadonly<Attempt>[]]) => [
    common,
    new Map(attempts.flatMap((record) => recordJobIds(record).map((id) => [id, record.status.threadId] as const))),
  ]));
};

const sourceThread = (id: string, origins: Readonly<JobLinks>, retryParents: Readonly<JobLinks>): string | undefined => {
  const visited = new Set<string>();
  let candidate: string | undefined = id;
  while (isDefined(candidate) && !visited.has(candidate)) {
    const thread = origins.get(candidate);
    if (isDefined(thread)) {
      return thread;
    }
    visited.add(candidate);
    candidate = retryParents.get(candidate);
  }
  // oxlint-disable-next-line no-undefined -- Telete can report jobs started outside Principia.
  return undefined;
};

export { activityOrigins, activityRecordKey, readProjectSeeds, readSavedSeeds, sourceThread };
export type { ActivityOrigins, ActivitySeed, ActivitySeedError, ActivitySeeds };
