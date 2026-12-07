import type { JsonObject, RelatedJobStatus, TeleteQueue } from "./telete-status";
import { describeJob, jobIdField, memberIds, objectField, relatedStatus, terminal, textField } from "./telete-status";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCiJob } from "#src/shared/managed-ci";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { linkedRetry } from "./telete-retry";
import { observeActivity } from "./telete-activity-command";

const maxEarlierJobs = 6;
const maxFirstRuns = 4;
const maxRecentRuns = 12;
const stageTextLimit = 128;
const reasonLimit = 512;
const maxTimestampSeconds = 8_640_000_000_000;
const millisecondsPerSecond = 1000;
const activityTimeout = 3000;

interface TeleteReportEvidence {
  readonly job: ManagedCiJob;
  readonly evidence: string;
  readonly observedAt: number;
}

interface JobRead {
  readonly current: Readonly<{ job: ManagedCiJob; value: JsonObject }>;
  readonly related: readonly RelatedJobStatus[];
  readonly beforeRetry?: Pick<RelatedJobStatus, "id" | "value">;
  readonly observedAt: number;
  readonly retryUnavailable: boolean;
}

interface Observations {
  readonly activity?: object;
  readonly current?: JobRead;
  readonly previous?: readonly RelatedJobStatus[];
}

const timestamp = (value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maxTimestampSeconds) {
    return new Date(value * millisecondsPerSecond).toISOString();
  }
  // oxlint-disable-next-line no-undefined -- Telete omits timestamps when it has no evidence.
  return undefined;
};

const code = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  // oxlint-disable-next-line no-undefined -- No exit code or signal exists for some outcomes.
  return undefined;
};

const diagnosticExcerpt = (value: unknown): string | undefined => {
  if (typeof value === "string") {
    return textField(value.trim().slice(-reasonLimit));
  }
  // oxlint-disable-next-line no-undefined -- Telete reports a diagnostic only when it has text.
  return undefined;
};

const runOutcome = (result: JsonObject): string => {
  if (result.timed_out === true) {
    return "timed out";
  }
  if (isDefined(textField(result.start_error) ?? textField(result.output_error) ?? code(result.signal))) {
    return "failed";
  }
  const exit = code(result.exit_code);
  if (exit === 0) {
    return "succeeded";
  }
  if (isDefined(exit)) {
    return "failed";
  }
  return "unavailable";
};

const reportedRun = (run: JsonObject): object => {
  const result = objectField(run.result);
  return {
    exitCode: code(result.exit_code),
    operation: jobIdField(run.operation),
    outcome: runOutcome(result),
    signal: code(result.signal),
    stage: textField(run.stage, stageTextLimit),
    startedAt: timestamp(run.stamp),
  };
};

const boundedRuns = (runs: readonly JsonObject[]): readonly JsonObject[] => {
  if (runs.length <= maxFirstRuns + maxRecentRuns) {
    return runs;
  }
  return [...runs.slice(0, maxFirstRuns), ...runs.slice(-maxRecentRuns)];
};

const lastFailure = (runs: readonly JsonObject[]): object | undefined => {
  const last = runs.findLast((run) => ["failed", "timed out"].includes(runOutcome(objectField(run.result))));
  if (last) {
    const { output_error, start_error, stderr, stdout } = objectField(last.result);
    return {
      excerpt: diagnosticExcerpt(start_error) ?? diagnosticExcerpt(output_error) ?? diagnosticExcerpt(stderr) ?? diagnosticExcerpt(stdout),
      operation: jobIdField(last.operation),
    };
  }
  // oxlint-disable-next-line no-undefined -- A successful run history has no failure excerpt.
  return undefined;
};

const stageRuns = (value: unknown): readonly JsonObject[] => {
  if (Array.isArray(value)) {
    return value.filter((run: unknown) => isJsonObject(run));
  }
  return [];
};

const timeline = (value: JsonObject): object => {
  const runs = stageRuns(value.runs);
  const included = boundedRuns(runs);
  const operation = objectField(value.operation);
  const name = jobIdField(operation.name);
  return {
    activeOperation: isDefined(name) && {
      name,
      phase: textField(operation.phase, stageTextLimit),
      startedAt: timestamp(operation.started),
    },
    diagnostic: lastFailure(runs),
    hasRetainedStageHistory: Array.isArray(value.runs),
    omittedRuns: runs.length - included.length,
    runs: included.map((run) => reportedRun(run)),
    submittedAt: timestamp(value.created),
    updatedAt: timestamp(value.updated),
  };
};

const jobEvidence = (job: Readonly<ManagedCiJob>): object => ({
  blocker: textField(job.blocker, reasonLimit),
  detail: textField(job.detail, reasonLimit),
  id: job.id,
  phase: job.phase,
  releaseId: job.releaseId,
  releasePhase: job.releasePhase,
  releaseStage: job.releaseStage,
  responsibleJob: job.responsibleJob,
  retryId: job.retryId,
  stage: job.stage,
});

const linkedEvidence = ({ id, value }: Pick<RelatedJobStatus, "id" | "value">): object => {
  if (!value) {
    return { gap: "Telete status unavailable", id };
  }
  const release = objectField(value.release);
  const failure = objectField(release.failure);
  return {
    detail: textField(failure.reason ?? value.last_error ?? value.outcome_message, reasonLimit),
    id,
    phase: textField(value.phase, stageTextLimit),
    releasePhase: textField(release.phase ?? value.release_phase, stageTextLimit),
    retryOf: jobIdField(value.retry_of),
    timeline: timeline(value),
  };
};

const readRetry = async (
  queue: Readonly<TeleteQueue>,
  current: JsonObject,
  { id, retryId }: Readonly<{ id: string; retryId: string }>,
): Promise<JobRead | undefined> => {
  try {
    const retry = await linkedRetry(queue, { id, members: memberIds(objectField(current.release).members), retryId });
    const { observedAt, value } = await relatedStatus(queue, retry.id);
    if (value && jobIdField(value.retry_of) === id) {
      const next = await describeJob(queue, value, true);
      return {
        beforeRetry: { id, value: current },
        current: { job: next.job, value },
        observedAt,
        related: next.related,
        retryUnavailable: false,
      };
    }
  } catch {
    // The current job still has usable status while its retry is unavailable.
  }
  // oxlint-disable-next-line no-undefined -- A linked retry can be between admission and observation.
  return undefined;
};

const readJob = async (queue: Readonly<TeleteQueue>, { observedAt, value }: Readonly<RelatedJobStatus & { value: JsonObject }>): Promise<JobRead> => {
  const { job, related } = await describeJob(queue, value, true);
  const { retryId } = job;
  const current = { current: { job, value }, observedAt, related, retryUnavailable: isDefined(retryId) };
  if (isDefined(retryId)) {
    return (await readRetry(queue, value, { id: job.id, retryId })) ?? current;
  }
  return current;
};

const queueReason = async (queue: Readonly<TeleteQueue>, job: Readonly<Pick<ManagedCiJob, "id" | "phase">>): Promise<object | undefined> => {
  const sample: { result?: object } = {};
  try {
    await observeActivity({
      binary: queue.binary,
      config: queue.config,
      onRecord: (record): void => {
        if (record.type === "queue" && record.queue.data) {
          const { data } = record.queue;
          const entry = [...data.running, ...data.waiting].find(({ id, phase }) => id === job.id && phase === job.phase);
          const reason = entry?.reason;
          if (reason) {
            sample.result = { blockingJob: reason.jobId, blockingPhase: reason.phase, kind: reason.kind };
          }
        }
      },
      signal: AbortSignal.timeout(activityTimeout),
    });
  } catch {
    // The current job status is useful when its separate queue observation fails.
  }
  return sample.result;
};

const readObservations = async (
  queue: Readonly<TeleteQueue>,
  id: string,
  history: readonly DeepReadonly<ManagedCiJob>[],
): Promise<Observations> => {
  const { observedAt, value } = await relatedStatus(queue, id);
  const [current, previous] = await Promise.all([
    value && readJob(queue, { id, observedAt, value }),
    Promise.all(history.map(async (job) => relatedStatus(queue, job.id))),
  ]);
  const job = current?.current.job;
  if (job && !terminal(job.releasePhase ?? job.phase)) {
    return { activity: await queueReason(queue, job), current, previous };
  }
  return { current, previous };
};

const describeHistory = (history: readonly DeepReadonly<ManagedCiJob>[], previous?: readonly RelatedJobStatus[]): object[] =>
  history.map((job, index) => ({ savedStatus: jobEvidence(job), teleteStatus: linkedEvidence(previous?.[index] ?? { id: job.id }) }));

const describeGaps = (observed: DeepReadonly<Observations>, earlierCount: number): string[] => {
  const gaps: string[] = [];
  if (observed.current?.retryUnavailable === true) {
    gaps.push("Telete reported a linked retry, but its current status was unavailable.");
  }
  if (earlierCount > maxEarlierJobs) {
    gaps.push("Earlier jobs exceed the report history limit.");
  }
  return gaps;
};

const describeObservation = (
  record: DeepReadonly<Attempt>,
  report: DeepReadonly<Pick<TeleteReportEvidence, "job" | "observedAt">>,
  observed: DeepReadonly<Observations>,
): string => {
  const { current } = observed;
  const previous = record.status.previousJobs ?? [];
  let source = "Last status saved by Principia; current Telete status unavailable.";
  if (current) {
    source = "Telete job status";
  }
  return JSON.stringify({
    activity: observed.activity,
    current: jobEvidence(report.job),
    currentSource: source,
    earlierJobs: describeHistory(previous.slice(-maxEarlierJobs), observed.previous),
    endpoint: record.status.endpoint,
    gaps: describeGaps(observed, previous.length),
    observedAt: new Date(report.observedAt).toISOString(),
    priorJobBeforeRetry: current?.beforeRetry && linkedEvidence(current.beforeRetry),
    relatedJobs: current?.related.map((entry) => linkedEvidence(entry)),
    submissionRequestedAt: timestamp(isDefined(record.submissionStartedAt) && Math.floor(record.submissionStartedAt / millisecondsPerSecond)),
    timeline: current && timeline(current.current.value),
  });
};

const reportEvidence = async (
  record: DeepReadonly<Attempt>,
  queue: () => Promise<TeleteQueue>,
): Promise<TeleteReportEvidence> => {
  const { job: saved, lastChecked, previousJobs = [] } = record.status;
  if (!saved) {
    throw new Error("This CI attempt has no submitted Telete job.");
  }
  const observed = await queue().then(async (available: Readonly<TeleteQueue>) =>
    readObservations(available, saved.id, previousJobs.slice(-maxEarlierJobs)))
    .catch((): Observations => ({}));
  const report = { job: observed.current?.current.job ?? saved, observedAt: observed.current?.observedAt ?? saved.observedAt ?? lastChecked ?? Date.now() };
  return { ...report, evidence: describeObservation(record, report, observed) };
};

export { reportEvidence, type TeleteReportEvidence };
