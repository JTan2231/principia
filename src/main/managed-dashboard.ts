import type { RawTeleteDashboardJob, RawTeleteDashboardQueue, TeleteDashboardCandidate } from "./telete-dashboard";
import type { TeleteDashboardJob, TeleteDashboardQueue } from "#src/shared/telete-dashboard";
import { mkdtemp, rm } from "node:fs/promises";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectFolder } from "#src/shared/rpc";
import type { TeleteQueue } from "./telete-status";
import { isDefined } from "#src/shared/optional";
import { jobByReference } from "./telete-status";
import nodePath from "node:path";
import { readTeleteDashboardQueues } from "./telete-dashboard";
import { tmpdir } from "node:os";

interface Receipt {
  readonly jobId: string;
  readonly threadId: string;
}

type OpenQueue = (attempt: DeepReadonly<Attempt>) => Promise<TeleteQueue>;

interface DashboardOptions {
  readonly binary: () => Promise<string>;
  readonly hasChat: (threadId: string) => boolean;
  readonly open: (attempt: DeepReadonly<Attempt>, observerConfig: () => Promise<string>) => Promise<TeleteQueue>;
}

const recoverReceipt = async (
  attempt: DeepReadonly<Attempt>,
  open: OpenQueue,
): Promise<Receipt | undefined> => {
  try {
    const job = await jobByReference(await open(attempt), attempt.status.clientId);
    if (job) {
      return { jobId: job.id, threadId: attempt.status.threadId };
    }
  } catch {
    // The normal managed CI observer also checks for the receipt on its next poll.
  }
  // oxlint-disable-next-line no-undefined -- The submission has no readable job receipt.
  return undefined;
};

const originMap = (attempts: readonly DeepReadonly<Attempt>[], recovered: readonly DeepReadonly<Receipt>[]): Map<string, string> => {
  const origins = new Map<string, string>();
  for (const { status } of attempts) {
    for (const job of status.previousJobs ?? []) {
      origins.set(job.id, status.threadId);
    }
    if (status.job) {
      origins.set(status.job.id, status.threadId);
    }
  }
  for (const { jobId, threadId } of recovered) {
    origins.set(jobId, threadId);
  }
  return origins;
};

const sourceThread = (
  { id, retryOf }: Readonly<RawTeleteDashboardJob>,
  origins: Readonly<Pick<ReadonlyMap<string, string>, "get">>,
  retryParents?: Readonly<Pick<ReadonlyMap<string, string>, "get">>,
): string | undefined => {
  let threadId = origins.get(id);
  let parent = retryOf;
  const visited = new Set([id]);
  while (!isDefined(threadId) && isDefined(parent) && !visited.has(parent)) {
    visited.add(parent);
    threadId = origins.get(parent);
    parent = retryParents?.get(parent);
  }
  return threadId;
};

const linkQueue = (
  queue: DeepReadonly<RawTeleteDashboardQueue>,
  attempts: readonly DeepReadonly<Attempt>[],
  recovered: readonly DeepReadonly<Receipt>[],
): TeleteDashboardQueue => {
  const origins = originMap(attempts, recovered);
  const linkJob = (job: Readonly<RawTeleteDashboardJob>): TeleteDashboardJob => ({
    id: job.id,
    phase: job.phase,
    threadId: sourceThread(job, origins, queue.retryParents),
  });
  const { active, error, id, queued, repository } = queue;
  return { active: active && linkJob(active), error, id, queued: queued.map((job) => linkJob(job)), repository };
};

const linkDashboard = async (
  queues: readonly DeepReadonly<RawTeleteDashboardQueue>[],
  records: readonly DeepReadonly<Attempt>[],
  { hasChat, open }: Readonly<{ hasChat: DashboardOptions["hasChat"]; open: OpenQueue }>,
): Promise<TeleteDashboardQueue[]> => {
  const grouped = Map.groupBy(records, ({ common }) => common);
  return Promise.all(queues.map(async (queue: DeepReadonly<RawTeleteDashboardQueue>) => {
    const attempts = grouped.get(queue.id) ?? [];
    const pending = attempts.filter(({ status, submissionStarted }) => submissionStarted === true && !status.job);
    const jobs = [...queue.queued];
    if (queue.active) {
      jobs.push(queue.active);
    }
    const known = originMap(attempts, []);
    let recovered: (Receipt | undefined)[] = [];
    // Queue-wide status omits client references. Look up approvals still waiting for a receipt.
    if (pending.length > 0 && jobs.some((job) => !isDefined(sourceThread(job, known, queue.retryParents)))) {
      recovered = await Promise.all(pending.map(async (attempt) => recoverReceipt(attempt, open)));
    }
    return linkQueue(
      queue,
      attempts.filter(({ status }) => hasChat(status.threadId)),
      recovered.filter((receipt) => isDefined(receipt)).filter(({ threadId }) => hasChat(threadId)),
    );
  }));
};

const readManagedDashboard = async (
  projects: readonly DeepReadonly<ProjectFolder>[] | undefined,
  records: readonly DeepReadonly<Attempt>[],
  { binary, hasChat, open }: DashboardOptions,
): Promise<TeleteDashboardQueue[]> => {
  const scratch: { directory?: Promise<string> } = {};
  // Read through a temporary config if the saved config points to a removed worktree.
  const openQueue: OpenQueue = async (record) => open(record, async () => {
    scratch.directory ??= mkdtemp(nodePath.join(tmpdir(), "principia-telete-dashboard-"));
    return nodePath.join(await scratch.directory, `${record.status.clientId}.json`);
  });
  try {
    const candidates = records.filter((record) => record.prepared === true).map((record): TeleteDashboardCandidate => ({
      common: record.common,
      open: async () => openQueue(record),
      repository: record.primary,
    }));
    const queues = await readTeleteDashboardQueues(projects, candidates, binary);
    return await linkDashboard(queues, records, { hasChat, open: openQueue });
  } finally {
    if (scratch.directory) {
      const directory = await scratch.directory.catch(() => "");
      if (directory) {
        await rm(directory, { force: true, recursive: true });
      }
    }
  }
};

export { readManagedDashboard };
