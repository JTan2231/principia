// oxlint-disable eslint/max-lines -- Keep subscription, refresh, and cache reconciliation in the activity controller.
import { ActivityCache, ownedQueue } from "./telete-activity-cache";
import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type {
  ActivityQueue, ActivityStatus, ActivityTiming, TeleteDashboardSnapshot, TeleteDashboardUpdate,
} from "#src/shared/telete-dashboard";
import type { ActivityRecord, QueueRead } from "./telete-activity-record";
import { ActivitySeedCatalog, observeSeedGroups } from "./telete-activity-seeds";
import { observeActivity, prepareActivityAnchor } from "./telete-activity-command";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JobProcessRoot } from "./owned-processes";
import { OwnedProcesses } from "./owned-processes";
import type { SeedGroup } from "./telete-activity-seeds";
import { isDefined } from "#src/shared/optional";
import { message } from "./managed-attempt";

const processDelay = 1500;
const refreshDelay = 5000;
const retryDelay = 10_000;
const seedRefreshDelay = 60_000;
const sequenceStep = 1;

type Publish = (update: DeepReadonly<TeleteDashboardUpdate>) => void;
type Timer = ReturnType<typeof setTimeout>;

interface DashboardOptions {
  readonly binary: () => Promise<string>;
  readonly dataDirectory: string;
  readonly codex: () => TeleteDashboardSnapshot["codex"];
  readonly owner: string;
  readonly origins: () => Promise<ActivityOrigins>;
  readonly projects: () => Promise<ActivitySeeds>;
  readonly saved: () => Promise<ActivitySeeds>;
  readonly publish: Publish;
}

interface AccountReport {
  readonly ids: Set<string>;
  readonly errors: string[];
  readonly started: number;
  readonly timing: ActivityTiming;
  queueError: boolean;
}

interface ActivitySession {
  readonly controller: AbortController;
  processTimer?: Timer;
  accountTimer?: Timer;
  seedTimer?: Timer;
  report?: AccountReport;
  current?: AccountReport;
  readingSeeds: boolean;
  discoveringSeeds: boolean;
  seedsDirty: boolean;
}

const CLEAR = { errors: [], phase: "observing" } as const;

class TeleteDashboard {
  private readonly options: DashboardOptions;
  private readonly subscribers = new Set<string>();
  private readonly cache = new ActivityCache();
  private readonly queueErrors = new Set<string>();
  private readonly seeds = new ActivitySeedCatalog();
  private origins: ActivityOrigins = { deletedThreads: new Set(), errors: [], receipts: new Map() };
  private status: DeepReadonly<ActivityStatus> = CLEAR;
  private accountStatus: DeepReadonly<ActivityStatus> = CLEAR;
  private sequence = 0;
  private session?: ActivitySession;
  private prepared?: Promise<readonly [Awaited<ReturnType<typeof prepareActivityAnchor>>, string]>;
  private originsRequest = 0;
  // The first ownership read sets this to an empty string on success.
  private originsError?: string;
  private readonly sampler = new OwnedProcesses();
  private processes: TeleteDashboardSnapshot["processes"] = { agents: [] };

  public constructor(options: DashboardOptions) {
    this.options = options;
  }

  public open(id: string): TeleteDashboardSnapshot {
    this.subscribers.add(id);
    return this.snapshot();
  }

  public snapshot(): TeleteDashboardSnapshot {
    return {
      codex: this.options.codex(),
      processes: this.processes,
      queues: [...this.cache.queues.values()].map(queue => this.visibleQueue(queue)),
      sequence: this.sequence,
      status: this.status,
    };
  }

  public start(): void {
    if (this.session) { return; }
    const session: ActivitySession = { controller: new AbortController(), discoveringSeeds: false, readingSeeds: false, seedsDirty: false };
    this.session = session;
    void this.account(session);
    this.seedsChanged();
    this.linksChanged();
    void this.observeProcesses(session);
  }

  public codexChanged(): void {
    this.emit({ codex: this.options.codex() });
  }

  private processRoots(): JobProcessRoot[] {
    return [...this.cache.queues.values()].flatMap(queue => {
      const { data, stateRoot } = this.visibleQueue(queue);
      if (!data) { return []; }
      return [...data.running, ...data.waiting].flatMap(job =>
        [job.processRoot, job.wakeRoot].filter(root => isDefined(root)).map(root => ({ jobId: job.id, pid: root.pid, started: root.started, stateRoot })));
    });
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The active session owns its next observation timer.
  private async observeProcesses(session: ActivitySession): Promise<void> {
    const processes = await this.sampler.observe(this.options.codex().pid, this.processRoots());
    if (!session.controller.signal.aborted) {
      this.processes = processes;
      this.emit({ processes });
      session.processTimer = setTimeout(() => { void this.observeProcesses(session); }, processDelay);
    }
  }

  public unsubscribe(id: string): void {
    this.subscribers.delete(id);
  }

  public async close(): Promise<void> {
    this.subscribers.clear();
    if (this.session) {
      clearTimeout(this.session.accountTimer);
      clearTimeout(this.session.processTimer);
      clearTimeout(this.session.seedTimer);
      this.session.controller.abort();
      delete this.session;
    }
    await Promise.allSettled([this.prepared]);
  }

  public linksChanged(): void {
    const { session } = this;
    if (session) {
      const request = this.originsRequest + sequenceStep;
      this.originsRequest = request;
      void this.readLinks(session.controller.signal, request);
    }
  }

  private async readLinks(signal: Pick<AbortSignal, "aborted">, request: number): Promise<void> {
    let { origins } = this;
    let failure = "";
    try {
      origins = await this.options.origins();
    } catch (error) {
      failure = `Could not read managed job ownership. ${message(error)}`;
    }
    if (!signal.aborted && request === this.originsRequest) {
      this.originsError = failure;
      this.applyOrigins(origins);
      this.publishStatus();
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Store the map returned by the current ownership read.
  private applyOrigins(origins: ActivityOrigins): void {
    this.origins = origins;
    for (const queue of this.cache.queues.values()) {
      this.emit({ queue });
    }
  }

  public seedsChanged(): void {
    const { session } = this;
    if (!session) {
      return;
    }
    clearTimeout(session.seedTimer);
    if (session.discoveringSeeds) {
      session.seedsDirty = true;
    } else {
      void this.discoverSeeds(session);
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The session owns discovery progress and its refresh timer.
  private async discoverSeeds(session: ActivitySession): Promise<void> {
    session.discoveringSeeds = true;
    await this.seeds.refresh({ ...this.options, changed: (): void => {
      this.reconcile();
      this.publishStatus();
    } }, session.controller.signal);
    session.discoveringSeeds = false;
    if (session.controller.signal.aborted) {
      return;
    }
    if (session.seedsDirty) {
      session.seedsDirty = false;
      this.seedsChanged();
    } else {
      this.reconcile();
      session.seedTimer = setTimeout(() => { this.linksChanged(); this.seedsChanged(); }, seedRefreshDelay);
    }
  }

  private visibleQueue(queue: DeepReadonly<ActivityQueue>): DeepReadonly<ActivityQueue> {
    return ownedQueue(queue, this.origins, this.options.owner);
  }

  private emit(update: DeepReadonly<Omit<TeleteDashboardUpdate, "sequence">>): void {
    this.sequence += sequenceStep;
    if (this.subscribers.size === 0) { return; }
    this.options.publish({ ...update, queue: update.queue && this.visibleQueue(update.queue), sequence: this.sequence });
  }

  private publishStatus(): void {
    const errors = [...this.accountStatus.errors, ...this.origins.errors, ...this.seeds.errors((id) => this.accountHas(id))];
    if (isDefined(this.originsError) && this.originsError.length > 0) { errors.push(this.originsError); }
    let { phase } = this.accountStatus;
    if (phase === "complete") {
      if (errors.length > 0 || this.queueErrors.size > 0) {
        phase = "partial";
      } else if (!isDefined(this.originsError) || this.seeds.pending || this.session?.readingSeeds === true) {
        phase = "observing";
      }
    }
    this.status = { ...this.accountStatus, errors: [...new Set(errors)], phase };
    this.emit({ status: this.status });
  }

  // oxlint-disable-next-line eslint/max-statements -- Keep each cache update and its error index in sync before publishing.
  private put(read: DeepReadonly<QueueRead>, repository?: string): string {
    const known = this.seeds.groups.get(read.commonDir ?? "")?.[0]?.repository;
    const { id, queue, removed } = this.cache.put(read, repository ?? known);
    for (const alias of removed ?? []) {
      this.queueErrors.delete(alias);
    }
    if (queue) {
      if (isDefined(queue.error)) {
        this.queueErrors.add(id);
      } else {
        this.queueErrors.delete(id);
      }
    }
    if (removed || queue) {
      this.emit({ queue, removed });
    }
    return id;
  }

  // oxlint-disable-next-line eslint/max-statements, typescript/prefer-readonly-parameter-types -- Accumulate records for the current report only.
  private accountRecord(record: DeepReadonly<ActivityRecord>, report: AccountReport, anchor: string): void {
    report.timing.firstRecordMs ??= performance.now() - report.started;
    switch (record.type) {
      case "queue": {
        if (record.queue.commonDir !== anchor) {
          report.ids.add(this.put(record.queue));
          report.queueError ||= Boolean(record.queue.error);
        } else if (isDefined(record.queue.error)) {
          report.errors.push(`Could not read the Telete activity observer config. ${record.queue.error}`);
        }
        break;
      }
      case "slot": {
        this.accountStatus = { ...this.accountStatus, slot: record.slot };
        this.publishStatus();
        break;
      }
      case "discovery": {
        this.accountDiscoveryError(report, record);
        break;
      }
      default: {
        break;
      }
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Each discovery error updates the in-flight report.
  private accountDiscoveryError(report: AccountReport, record: DeepReadonly<Extract<ActivityRecord, { type: "discovery" }>>): void {
    const { error, path, source } = record;
    report.errors.push(`${path ?? source}: ${error}`);
    const next: ActivityStatus = { ...this.accountStatus, errors: [...report.errors], phase: "partial" };
    if (source === "shared_scheduler" && !isDefined(path)) {
      delete next.slot;
    }
    this.accountStatus = next;
    this.publishStatus();
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Account and legacy reads share the same runtime preparation.
  private prepare(): NonNullable<TeleteDashboard["prepared"]> {
    this.prepared ??= Promise.all([prepareActivityAnchor(this.options.dataDirectory), this.options.binary()]);
    return this.prepared;
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Only the active session may schedule its next report.
  private async account(session: ActivitySession): Promise<void> {
    const report: AccountReport = { errors: [], ids: new Set(), queueError: false, started: performance.now(), timing: {} };
    const { signal } = session.controller;
    session.current = report;
    const delay = await this.runReport(session, report);
    if (!signal.aborted) {
      session.accountTimer = setTimeout(() => { void this.account(session); }, delay);
    }
  }

  // oxlint-disable-next-line eslint/max-statements, typescript/prefer-readonly-parameter-types -- The report is accumulated from streamed records.
  private async runReport(session: ActivitySession, report: AccountReport): Promise<number> {
    const { signal } = session.controller;
    try {
      const [anchor, binary] = await this.prepare();
      report.timing.startupMs = performance.now() - report.started;
      await observeActivity({
        all: true,
        binary,
        config: anchor.config,
        onRecord: (record): void => {
          if (!signal.aborted) {
            this.accountRecord(record, report, anchor.commonDir);
          }
        },
        signal,
      });
      if (!signal.aborted) {
        this.completeReport(session, report);
      }
      return refreshDelay;
    } catch (error) {
      if (!signal.aborted) {
        this.stopReport(session, report, error);
      }
      return retryDelay;
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Reset the failed active report and leave the queue cache available.
  private stopReport(session: ActivitySession, report: DeepReadonly<AccountReport>, error: unknown): void {
    delete this.prepared;
    delete session.current;
    delete session.report;
    this.accountStatus = {
      errors: [...report.errors, message(error)],
      phase: "stopped",
      timing: { ...report.timing, completedMs: performance.now() - report.started },
    };
    this.publishStatus();
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Promote the in-flight report before reconciling queue membership.
  private completeReport(session: ActivitySession, report: AccountReport): void {
    if (!isDefined(report.timing.firstRecordMs)) {
      throw new Error("Telete did not return an activity report.");
    }
    delete session.current;
    session.report = report;
    let phase: ActivityStatus["phase"] = "complete";
    if (report.errors.length > 0 || report.queueError) {
      phase = "partial";
    }
    this.accountStatus = {
      ...this.accountStatus,
      errors: report.errors,
      phase,
      timing: { ...report.timing, completedMs: performance.now() - report.started },
    };
    this.reconcile();
    this.publishStatus();
  }

  private retire(report: DeepReadonly<Pick<AccountReport, "errors" | "ids" | "queueError">>): void {
    if (this.session?.current || this.session?.discoveringSeeds === true) { return; }
    const removed = [...this.cache.queues.keys()].filter((id) => !report.ids.has(id) && !this.seeds.groups.has(id));
    if (report.errors.length > 0 || report.queueError || !this.seeds.complete) {
      this.markMissing(removed);
    } else if (removed.length > 0) {
      for (const id of removed) {
        this.cache.queues.delete(id);
        this.queueErrors.delete(id);
      }
      this.emit({ removed });
    }
  }

  private markMissing(ids: readonly string[]): void {
    for (const id of ids) {
      const queue = this.cache.queues.get(id);
      if (queue && !isDefined(queue.error)) {
        const stale = { ...queue, error: "This queue was missing from an incomplete observation." };
        this.cache.queues.set(id, stale);
        this.queueErrors.add(id);
        this.emit({ queue: stale });
      }
    }
  }

  private accountHas(id: string): boolean {
    return this.session?.current?.ids.has(id) === true || this.session?.report?.ids.has(id) === true;
  }

  private reconcile(): void {
    const { session } = this;
    const report = session?.report;
    if (!session || !report) {
      return;
    }
    this.retire(report);
    if (!session.readingSeeds) {
      const missing = [...this.seeds.groups].filter((group: SeedGroup) => !this.accountHas(group[0]));
      if (missing.length > 0) {
        void this.observeSeeds(session, missing);
      }
    }
  }

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The active session owns its legacy queue reads.
  private async observeSeeds(session: ActivitySession, groups: DeepReadonly<readonly SeedGroup[]>): Promise<void> {
    session.readingSeeds = true;
    const { signal } = session.controller;
    try {
      const [, binary] = await this.prepare();
      await observeSeedGroups(groups, {
        binary,
        missing: (id): boolean => !signal.aborted && !this.accountHas(id) && this.seeds.groups.has(id),
        onQueue: (read, repository): void => { this.put(read, repository); },
        signal,
      });
    } catch (error) {
      if (!signal.aborted) {
        this.accountStatus = { ...this.accountStatus, errors: [...this.accountStatus.errors, message(error)], phase: "partial" };
      }
    } finally {
      session.readingSeeds = false;
      if (!signal.aborted) {
        this.publishStatus();
      }
    }
  }
}

export { TeleteDashboard };
