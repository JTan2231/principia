import type { ActivityAction, ActivityJob, ActivityQueueData, ActivityReason, ActivityRelease, ActivitySlot } from "#src/shared/telete-dashboard";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { readObject } from "./telete-runtime";

type Fields = Readonly<Record<string, unknown>>;

interface QueueRead {
  commonDir?: string;
  stateRoot: string;
  observedAt: number;
  readDurationMs: number;
  data?: ActivityQueueData;
  error?: string;
}

type ActivityRecord =
  | { type: "queue"; queue: QueueRead }
  | { type: "slot"; slot: ActivitySlot }
  | { type: "discovery"; source: string; path?: string; error: string };

const object = (value: unknown): Fields => {
  if (!isJsonObject(value)) {
    throw new Error("Telete activity returned an invalid object.");
  }
  return value;
};

const string = (value: unknown): string => {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("Telete activity returned invalid text.");
  }
  return value;
};

const optional = <Entry>(value: unknown, parse: (entry: unknown) => Entry): Entry | undefined => {
  if (isDefined(value)) {
    return parse(value);
  }
  // oxlint-disable-next-line eslint/no-undefined -- The activity protocol omits optional fields.
  return undefined;
};

const optionalString = (value: unknown): string | undefined => optional(value, string);

const nullableString = (value: unknown): string | undefined => {
  if (value !== null) {
    return string(value);
  }
  // oxlint-disable-next-line eslint/no-undefined -- Telete sends null for an unavailable path.
  return undefined;
};

const number = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("Telete activity returned an invalid number.");
  }
  return value;
};

const boolean = (value: unknown): boolean => {
  if (typeof value !== "boolean") {
    throw new TypeError("Telete activity returned an invalid flag.");
  }
  return value;
};

const list = <Entry>(value: unknown, parse: (fields: Fields) => Entry): Entry[] => {
  if (!Array.isArray(value)) {
    throw new TypeError("Telete activity returned an invalid list.");
  }
  return value.map((entry: unknown) => parse(object(entry)));
};

const action = (fields: Fields): ActivityAction => ({
  jobId: string(fields.job_id),
  kind: string(fields.kind),
});

const reason = (value: unknown): ActivityReason => {
  const fields = object(value);
  return {
    jobId: optionalString(fields.job_id),
    kind: string(fields.kind),
    phase: optionalString(fields.phase),
    stateRoot: optionalString(fields.state_root),
  };
};

const millisecondsPerSecond = 1000;

const readRoot = (value: unknown): NonNullable<ActivityJob["processRoot"]> => {
  const fields = object(value);
  return { operation: string(fields.operation), pid: number(fields.pid), started: string(fields.started) };
};

const readOrigin = (value: unknown): NonNullable<ActivityJob["origin"]> => {
  const fields = object(value);
  return { profile: string(fields.profile), threadId: optionalString(fields.thread_id) };
};

const job = (fields: Fields): ActivityJob => ({
  id: string(fields.id),
  origin: optional(fields.principia_origin, readOrigin),
  phase: string(fields.phase),
  processRoot: optional(fields.process_root, readRoot),
  reason: optional(fields.reason, reason),
  retryOf: optionalString(fields.retry_of),
  stage: optionalString(fields.stage),
  updatedAt: number(fields.updated) * millisecondsPerSecond,
  wakeRoot: optional(fields.wake_process_root, readRoot),
});

const releaseFailure = (value: unknown): NonNullable<ActivityRelease["failure"]> => {
  const { job: id, stage } = object(value);
  return { job: string(id), stage: string(stage) };
};

const release = (fields: Fields): ActivityRelease => ({
  action: optional(fields.action, (value) => action(object(value))),
  failure: optional(fields.failure, releaseFailure),
  id: string(fields.id),
  members: list(fields.members, (member) => ({ id: string(member.id), phase: optionalString(member.phase) })),
  membershipPartial: boolean(fields.membership_partial),
  phase: optionalString(fields.phase),
  retryId: optionalString(fields.retry_id),
  retryOf: optionalString(fields.retry_of),
});

const queue = (fields: Fields, observedAt: number): QueueRead => {
  const identity = object(fields.queue);
  const result: QueueRead = {
    commonDir: nullableString(identity.common_git_dir),
    observedAt,
    readDurationMs: number(fields.read_duration_ms),
    stateRoot: string(identity.state_root),
  };
  if (fields.type === "queue_error") {
    result.error = string(fields.error);
  } else {
    result.data = {
      attention: list(fields.attention, action),
      recentOutcomes: list(fields.recent_outcomes, job),
      releases: list(fields.releases, release),
      running: list(fields.running, job),
      waiting: list(fields.waiting, job),
    };
  }
  return result;
};

const slot = (value: unknown, observedAt: number): ActivitySlot => {
  if (value === null) {
    // oxlint-disable-next-line unicorn/no-null -- A null holder records a sampled idle slot.
    return { holder: null, observedAt };
  }
  const holder = object(value);
  return {
    holder: { currentBoot: boolean(holder.current_boot), job: string(holder.job), stateRoot: string(holder.state_root) },
    observedAt,
  };
};

const activityRecord = (line: string): ActivityRecord => {
  const fields = readObject(line);
  const version = 1;
  if (fields.version !== version || fields.refresh !== version) {
    throw new Error("Telete returned an unsupported activity report.");
  }
  const observedAt = number(fields.observed_at);
  switch (fields.type) {
    case "queue_snapshot":
    case "queue_error": {
      return { queue: queue(fields, observedAt), type: "queue" };
    }
    case "shared_slot": {
      return { slot: slot(fields.holder, observedAt), type: "slot" };
    }
    case "discovery_error": {
      return { error: string(fields.error), path: nullableString(fields.path), source: string(fields.source), type: "discovery" };
    }
    default: {
      throw new Error("Telete returned an unknown activity record.");
    }
  }
};

export { activityRecord, type ActivityRecord, type QueueRead };
