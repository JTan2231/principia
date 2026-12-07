// oxlint-disable eslint/max-lines -- Keep subscription, refresh, and cache reconciliation in the activity controller.
import { ActivityCache, linkedQueue } from "./telete-activity-cache";
import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type {
  ActivityQueue, ActivityStatus, ActivityTiming, TeleteAttentionDismissal, TeleteDashboardSnapshot, TeleteDashboardUpdate,
} from "#src/shared/telete-dashboard";
import type { ActivityRecord, QueueRead } from "./telete-activity-record";
import { ActivitySeedCatalog, observeSeedGroups } from "./telete-activity-seeds";
import { observeActivity, prepareActivityAnchor } from "./telete-activity-command";
import { ActivityDismissals } from "./telete-attention-dismissals";
import type { DeepReadonly } from "#src/shared/readonly";
import type { SeedGroup } from "./telete-activity-seeds";
import { isDefined } from "#src/shared/optional";
import { message } from "./managed-attempt";

const refreshDelay = 5000;
const retryDelay = 10_000;
const seedRefreshDelay = 60_000;
const sequenceStep = 1;

type Publish = (update: DeepReadonly<TeleteDashboardUpdate>) => void;
type Timer = ReturnType<typeof setTimeout>;

interface DashboardOptions {
  readonly binary: () => Promise<string>;
  readonly dataDirectory: string;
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
  private readonly dismissals: ActivityDismissals;
  private readonly queueErrors = new Set<string>();
  private readonly seeds = new ActivitySeedCatalog();
  private origins: ActivityOrigins = new Map();
  private status: DeepReadonly<ActivityStatus> = CLEAR;
  private accountStatus: DeepReadonly<ActivityStatus> = CLEAR;
  private sequence = 0;
  private session?: ActivitySession;
  private prepared?: Promise<readonly [Awaited<ReturnType<typeof prepareActivityAnchor>>, string]>;
  private originsRequest = 0;

  public constructor(options: DashboardOptions) {
    this.options = options;
    this.dismissals = new ActivityDismissals(options.dataDirectory);
  }

  public async open(id: string): Promise<TeleteDashboardSnapshot> {
    this.subscribers.add(id);
    await this.dismissals.load().catch(() => {
      // Observation remains available. A failed load is reported if a user tries to dismiss a row.
    });
    if (this.subscribers.has(id) && !this.session) {
      const session: ActivitySession = { controller: new AbortController(), discoveringSeeds: false, readingSeeds: false, seedsDirty: false };
      this.session = session;
      void this.account(session);
      this.seedsChanged();
      this.linksChanged();
    }
    return { queues: [...this.cache.queues.values()].map((queue) => this.visibleQueue(queue)), sequence: this.sequence, status: this.status };
  }

  public async dismissAttention(dismissal: DeepReadonly<TeleteAttentionDismissal>): Promise<void> {
    const { jobId, kind, stateRoot } = dismissal;
    const matches = (queue: DeepReadonly<ActivityQueue>): boolean => queue.stateRoot === stateRoot &&
      queue.data?.attention.some((action) => action.jobId === jobId && action.kind === kind) === true;
    if (!this.dismissals.has(stateRoot, dismissal) && ![...this.cache.queues.values()].some((queue) => matches(queue))) {
      throw new Error("This Telete action no longer needs attention.");
    }
    await this.dismissals.save(dismissal);
    if (this.session) {
      for (const queue of this.cache.queues.values()) {
        if (matches(queue)) {
          this.emit({ queue });
        }
      }
    }
  }

  public async flushDismissals(): Promise<void> {
    return this.dismissals.flush();
  }

  public unsubscribe(id: string): void {
    this.subscribers.delete(id);
    if (this.subscribers.size === 0) {
      this.close();
    }
  }

  public close(): void {
    this.subscribers.clear();
    if (this.session) {
      clearTimeout(this.session.accountTimer);
      clearTimeout(this.session.seedTimer);
      this.session.controller.abort();
      delete this.session;
    }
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
    const origins = await this.options.origins().catch(() => this.origins);
    if (signal.aborted || request !== this.originsRequest) {
      return;
    }
    const old = this.origins;
    this.origins = origins;
    for (const queue of this.cache.queues.values()) {
      if (isDefined(queue.commonDir) && (old.has(queue.commonDir) || origins.has(queue.commonDir))) {
        this.emit({ queue });
      }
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
      session.seedTimer = setTimeout(() => { this.seedsChanged(); }, seedRefreshDelay);
    }
  }

  private visibleQueue(queue: DeepReadonly<ActivityQueue>): DeepReadonly<ActivityQueue> {
    const linked = linkedQueue(queue, this.origins);
    if (!linked.data) {
      return linked;
    }
    const attention = linked.data.attention.map((action) =>
      this.dismissals.has(linked.stateRoot, action) ? { ...action, dismissed: true } : action);
    return { ...linked, data: { ...linked.data, attention } };
  }

  private emit(update: DeepReadonly<Omit<TeleteDashboardUpdate, "sequence">>): void {
    this.sequence += sequenceStep;
    this.options.publish({ ...update, queue: update.queue && this.visibleQueue(update.queue), sequence: this.sequence });
  }

  private publishStatus(): void {
    const errors = [...this.accountStatus.errors, ...this.seeds.errors((id) => this.accountHas(id))];
    let { phase } = this.accountStatus;
    if (phase === "complete") {
      if (errors.length > 0 || this.queueErrors.size > 0) {
        phase = "partial";
      } else if (this.seeds.pending || this.session?.readingSeeds === true) {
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
    if (report.errors.length > 0 || report.queueError || !this.seeds.complete || this.session?.current || this.session?.discoveringSeeds === true) {
      return;
    }
    const removed = [...this.cache.queues.keys()].filter((id) => !report.ids.has(id) && !this.seeds.groups.has(id));
    if (removed.length > 0) {
      for (const id of removed) {
        this.cache.queues.delete(id);
        this.queueErrors.delete(id);
      }
      this.emit({ removed });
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
