import type { ActivitySeed, ActivitySeeds } from "./managed-dashboard";
import type { DeepReadonly } from "#src/shared/readonly";
import type { QueueRead } from "./telete-activity-record";
import { isDefined } from "#src/shared/optional";
import { message } from "./managed-attempt";
import { observeActivity } from "./telete-activity-command";

type SeedGroup = readonly [string, readonly DeepReadonly<ActivitySeed>[]];

interface SeedReads {
  readonly binary: string;
  readonly signal: Pick<AbortSignal, "aborted" | "addEventListener" | "removeEventListener" | "throwIfAborted">;
  readonly missing: (id: string) => boolean;
  readonly onQueue: (record: DeepReadonly<QueueRead>, repository: string) => void;
}

const seedConcurrency = 2;

const readCandidate = async (seed: DeepReadonly<ActivitySeed>, { binary, signal }: SeedReads): Promise<QueueRead> => {
  const read: { queue?: DeepReadonly<QueueRead>; error: string } = { error: "Telete did not report this queue." };
  const started = Date.now();
  try {
    await observeActivity({
      binary,
      config: seed.config,
      onRecord: (record): void => {
        if (record.type === "queue" && record.queue.commonDir === seed.common) {
          read.queue = record.queue;
        } else if (record.type === "discovery") {
          read.error = record.error;
        }
      },
      signal,
    });
  } catch (error) {
    read.error = message(error);
  }
  return read.queue ?? {
    commonDir: seed.common, error: read.error, observedAt: started, readDurationMs: Date.now() - started, stateRoot: "",
  };
};

const readGroup = async ([id, candidates]: SeedGroup, options: SeedReads): Promise<void> => {
  const { missing, onQueue, signal } = options;
  const result: { last?: { readonly read: DeepReadonly<QueueRead>; readonly repository: string } } = {};
  for (const candidate of candidates) {
    if (result.last?.read.data || signal.aborted || !missing(id)) {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop -- Try the next config only if this one could not read the queue.
    result.last = { read: await readCandidate(candidate, options), repository: candidate.repository };
  }
  if (result.last && !signal.aborted && missing(id)) {
    onQueue(result.last.read, result.last.repository);
  }
};

const observeSeedGroups = async (groups: readonly SeedGroup[], options: SeedReads): Promise<void> => {
  const pending = groups.values();
  await Promise.all(Array.from({ length: Math.min(seedConcurrency, groups.length) }, async () => {
    for (const group of pending) {
      if (options.signal.aborted) {
        break;
      }
      // oxlint-disable-next-line no-await-in-loop -- Each worker waits for one queue before taking the next.
      await readGroup(group, options);
    }
  }));
};

const retainFailedSeeds = (
  next: DeepReadonly<ActivitySeeds>,
  previous?: DeepReadonly<ActivitySeeds>,
): DeepReadonly<ActivitySeeds> => {
  if (!previous || next.errors.length === 0) {
    return next;
  }
  const current = new Set(next.candidates.map(({ config }) => config));
  const failed = new Set(next.errors.map(({ common }) => common).filter((common) => isDefined(common)));
  const unidentified = next.errors.some(({ common }) => !isDefined(common));
  const retained = previous.candidates.filter(({ common, config }) => !current.has(config) && (unidentified || failed.has(common)));
  return { candidates: [...next.candidates, ...retained], errors: next.errors };
};

type SeedSource = "projects" | "saved";
const seedSources = { projects: "Codex projects", saved: "saved CI approvals" };

interface SeedDiscoveryOptions {
  readonly projects: () => Promise<ActivitySeeds>;
  readonly saved: () => Promise<ActivitySeeds>;
  readonly changed: () => void;
}

const readSource = async (read: () => Promise<ActivitySeeds>): Promise<
  { readonly seeds: DeepReadonly<ActivitySeeds> } | { readonly error: string }
> => {
  try {
    return { seeds: await read() };
  } catch (error) {
    return { error: message(error) };
  }
};

class ActivitySeedCatalog {
  private readonly results = new Map<SeedSource, DeepReadonly<ActivitySeeds>>();
  private readonly failures = new Map<SeedSource, string>();
  public groups = new Map<string, readonly DeepReadonly<ActivitySeed>[]>();

  public async refresh(options: SeedDiscoveryOptions, signal: Pick<AbortSignal, "aborted">): Promise<void> {
    await Promise.all([this.read("projects", options, signal), this.read("saved", options, signal)]);
  }

  private async read(source: SeedSource, options: SeedDiscoveryOptions, signal: Pick<AbortSignal, "aborted">): Promise<void> {
    const result = await readSource(options[source]);
    if (signal.aborted) {
      return;
    }
    if ("seeds" in result) {
      this.results.set(source, retainFailedSeeds(result.seeds, this.results.get(source)));
      this.failures.delete(source);
    } else {
      this.failures.set(source, `Could not look up older Telete queues in ${seedSources[source]}. ${result.error}`);
    }
    this.groups = Map.groupBy(
      [...(this.results.get("projects")?.candidates ?? []), ...(this.results.get("saved")?.candidates ?? [])],
      ({ common }) => common,
    );
    options.changed();
  }

  public get pending(): boolean {
    return !this.checked("projects") || !this.checked("saved");
  }

  private checked(source: SeedSource): boolean {
    return this.results.has(source) || this.failures.has(source);
  }

  public get complete(): boolean {
    return !this.pending && this.failures.size === 0 && [...this.results.values()].every(({ errors }) => errors.length === 0);
  }

  public errors(accountHas: (id: string) => boolean): string[] {
    const warnings = [...this.results.values()].flatMap(({ errors }) => errors
      .filter(({ common }) => !isDefined(common) || !accountHas(common))
      .map(({ error, path }) => `${path}: ${error}`));
    return [...this.failures.values(), ...warnings];
  }
}

export { ActivitySeedCatalog, observeSeedGroups, type SeedGroup };
