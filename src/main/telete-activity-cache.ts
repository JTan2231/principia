import type { ActivityJob, ActivityQueue } from "#src/shared/telete-dashboard";
import type { ActivityOrigins } from "./managed-dashboard";
import type { DeepReadonly } from "#src/shared/readonly";
import type { QueueRead } from "./telete-activity-record";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";

type CachedQueue = DeepReadonly<ActivityQueue>;

const repositoryName = (stateRoot: string, commonDir?: string): string => {
  if (isDefined(commonDir) && nodePath.basename(commonDir) === ".git") {
    return nodePath.dirname(commonDir);
  }
  return commonDir ?? stateRoot;
};

const ownedQueue = (queue: CachedQueue, origins: DeepReadonly<ActivityOrigins>, owner: string): CachedQueue => {
  const { data, stateRoot } = queue;
  if (!data) { return queue; }
  const receipts = origins.receipts.get(stateRoot);
  const active = (jobs: readonly DeepReadonly<ActivityJob>[]): ActivityJob[] => jobs.flatMap(job => {
    if (job.origin && job.origin.profile !== owner) { return []; }
    if (!job.origin && receipts?.has(job.id) !== true) { return []; }
    let threadId = job.origin?.threadId;
    if (receipts?.has(job.id) === true) { threadId = receipts.get(job.id); }
    if (isDefined(threadId) && origins.deletedThreads.has(threadId)) { return [job]; }
    return [{ ...job, threadId }];
  });
  const running = active(data.running);
  const waiting = active(data.waiting);
  const ids = new Set([...running, ...waiting].map(({ id }: DeepReadonly<ActivityJob>) => id));
  return { ...queue, data: { attention: data.attention.filter(action => ids.has(action.jobId)), recentOutcomes: [], releases: [], running, waiting } };
};

interface PutResult {
  readonly id: string;
  readonly queue?: CachedQueue;
  readonly removed?: string[];
}

interface SuccessfulRead {
  readonly data: NonNullable<CachedQueue["data"]>;
  readonly observedAt: number;
}

const successful = (queue?: CachedQueue): SuccessfulRead | undefined => {
  if (queue?.data && typeof queue.lastSuccessAt === "number") {
    return { data: queue.data, observedAt: queue.lastSuccessAt };
  }
  // oxlint-disable-next-line eslint/no-undefined -- A queue can have only failed reads.
  return undefined;
};

const latestObservation = <Read extends Readonly<{ observedAt: number }>>(first?: Read, second?: Read): Read | undefined => {
  if (second && (!first || second.observedAt >= first.observedAt)) {
    return second;
  }
  return first;
};

interface Merge {
  readonly id: string;
  readonly read: DeepReadonly<QueueRead>;
  readonly existing?: CachedQueue;
  readonly alias?: CachedQueue;
  readonly repository?: string;
}

const readRoot = ({ stateRoot }: DeepReadonly<QueueRead>, previous?: CachedQueue): string => {
  if (stateRoot.length > 0) {
    return stateRoot;
  }
  return previous?.stateRoot ?? "";
};

const mergeQueue = ({ alias, existing, id, read, repository }: Merge): CachedQueue | undefined => {
  const { commonDir, data, observedAt } = read;
  const prior = latestObservation(existing, alias);
  const latest = latestObservation<DeepReadonly<QueueRead>>(prior, read) ?? read;
  const last = latestObservation(successful(existing), successful(alias));
  const success = latestObservation(last, data && { data, observedAt });

  if (latest === existing && !alias && last?.observedAt === success?.observedAt && !isDefined(repository)) {
    // oxlint-disable-next-line eslint/no-undefined -- The stale read did not change the cached result.
    return undefined;
  }

  const stateRoot = readRoot(latest, prior);
  const effectiveCommon = commonDir ?? existing?.commonDir;
  return {
    commonDir: effectiveCommon,
    data: success?.data,
    error: latest.error,
    id,
    lastSuccessAt: success?.observedAt,
    observedAt: latest.observedAt,
    readDurationMs: latest.readDurationMs,
    repository: repository ?? existing?.repository ?? repositoryName(stateRoot, effectiveCommon),
    stateRoot,
  };
};

class ActivityCache {
  public readonly queues = new Map<string, CachedQueue>();

  private knownQueue({ commonDir, stateRoot }: DeepReadonly<QueueRead>): CachedQueue | undefined {
    if (isDefined(commonDir)) {
      return this.queues.get(commonDir);
    }
    return [...this.queues.values()].find((queue) => queue.stateRoot === stateRoot);
  }

  private runtimeAlias({ commonDir, stateRoot }: DeepReadonly<QueueRead>): CachedQueue | undefined {
    if (isDefined(commonDir) && stateRoot !== commonDir) {
      const match = this.queues.get(stateRoot);
      if (match && !isDefined(match.commonDir)) {
        return match;
      }
    }
    // oxlint-disable-next-line eslint/no-undefined -- Aliases exist only for a previously unresolved Git identity.
    return undefined;
  }

  public put(read: DeepReadonly<QueueRead>, repository?: string): PutResult {
    const existing = this.knownQueue(read);
    const id = read.commonDir ?? existing?.id ?? read.stateRoot;
    const alias = this.runtimeAlias(read);
    const queue = mergeQueue({ alias, existing, id, read, repository });
    if (!queue) {
      return { id };
    }
    this.queues.set(id, queue);
    if (alias) {
      this.queues.delete(alias.id);
    }
    return { id, queue, removed: alias && [alias.id] };
  }
}

export { ActivityCache, ownedQueue };
