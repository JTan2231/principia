import type { ManagedCiAction, ManagedCiJob } from "#src/shared/managed-ci";
import { commandError, readObject, runCommand } from "./telete-runtime";
import type { CommandResult } from "./telete-runtime";
import type { DeepReadonly } from "#src/shared/readonly";
import { access } from "node:fs/promises";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import nodePath from "node:path";

const maxTokenLength = 128;
const maxFieldLength = 2048;
const mutationTimeout = 30_000;
const statusTimeout = 8000;

const jobId = /^[A-Za-z0-9_-]{1,128}$/u;

type JsonObject = Readonly<Record<string, unknown>>;
interface JobStatus {
  job: ManagedCiJob;
  members: (string | undefined)[];
  retryOf?: string;
}

interface TeleteResponse {
  value: JsonObject;
  error?: Error;
}

interface TeleteQueue {
  binary: string;
  config: string;
  env?: Readonly<Record<string, string>>;
}

const textField = (value: unknown, max = maxFieldLength): string | undefined => {
  if (typeof value === "string" && value.length > 0) {
    return value.slice(0, max);
  }
  // oxlint-disable-next-line no-undefined -- An absent text field has no string value.
  return undefined;
};

const jobIdField = (value: unknown): string | undefined => {
  if (typeof value === "string" && jobId.test(value)) {
    return value;
  }
  // oxlint-disable-next-line no-undefined -- An invalid job ID has no usable value.
  return undefined;
};

const objectField = (value: unknown): JsonObject => {
  if (isJsonObject(value)) {
    return value;
  }
  return {};
};

const commandResponse = (result: DeepReadonly<CommandResult>, operation: string, mutation: boolean): TeleteResponse => {
  if (!result.error) {
    return { value: readObject(result.stdout) };
  }
  const error = commandError(result, `Telete ${operation} failed or timed out.`);
  error.cause = result.error;
  if (!mutation || !result.stdout.trim()) {
    throw error;
  }
  try {
    return { error, value: readObject(result.stdout) };
  } catch {
    throw error;
  }
};

const queueCommand = async (queue: Readonly<TeleteQueue>, args: readonly string[], mutation = false): Promise<TeleteResponse> => {
  const [operation = "command"] = args;
  let timeout = statusTimeout;
  if (mutation) {
    timeout = mutationTimeout;
  }
  const result = await runCommand(queue.binary, ["--config", queue.config, "--json", ...args], {
    cwd: nodePath.dirname(queue.config),
    env: queue.env,
    timeout,
  });
  return commandResponse(result, operation, mutation);
};

const terminal = (phase: string): boolean => phase === "failed" || phase === "succeeded" || phase === "cancelled";

const releaseActions = (release: JsonObject, phase: string): ManagedCiAction[] => {
  const actions: ManagedCiAction[] = ["refresh"];
  if (phase === "awaiting_repair" || release.next_action === "repair") {
    actions.push("repair");
  }
  if (phase === "blocked" || release.next_action === "recover") {
    actions.push("recover");
  }
  return actions;
};
const actionsFor = (value: JsonObject, id: string, phase: string): ManagedCiAction[] => {
  const release = objectField(value.release);
  const actions = releaseActions(release, phase);
  if (release.next_action === "merge" || (phase === "waiting_merge" && value.merge_requested !== true)) {
    actions.push("merge");
  }
  if (release.next_action === "retry") {
    actions.push("retry");
  }
  if (
    !terminal(phase) &&
    value.cancel_requested !== true &&
    (!isDefined(release.id) || (Array.isArray(release.members) && release.members.includes(id)))
  ) {
    actions.push("cancel");
  }
  return actions;
};

const succeeded = (job: Readonly<Pick<ManagedCiJob, "phase" | "releasePhase">>): boolean =>
  job.phase === "succeeded" && (!isDefined(job.releasePhase) || job.releasePhase === "succeeded");

const stageByPhase: Record<string, string> = {
  analyzing: "analyze",
  checking: "check",
  checking_release: "release_check",
  composing: "compose",
  deploying: "deploy",
  fixing: "fix",
  merging: "merge",
  preparing: "prepare",
  repairing: "repair",
  repairing_merge: "merge_repair",
  repairing_release: "release_repair",
};

const stoppedStage = (value: JsonObject): JsonObject => {
  if (!Array.isArray(value.stages)) {
    return {};
  }
  const phase = textField(value.stopped_phase) ?? textField(objectField(value.operation).phase);
  const stage = stageByPhase[phase ?? ""];
  const stages = value.stages.filter(isJsonObject);
  return (
    stages.find((entry: JsonObject) => entry.status === "unresolved") ??
    stages.find((entry: JsonObject) => entry.stage === stage) ??
    stages.findLast((entry: JsonObject) => entry.status === "failed") ??
    {}
  );
};

const retainedDiagnostic = async (value: JsonObject, stateRoot: string | undefined, id: string): Promise<string | undefined> => {
  const stage = stoppedStage(value);
  const operation = objectField(value.operation);
  const name = jobIdField(operation.name) ?? jobIdField(stage.operation);
  if (!isDefined(stateRoot) || !stateRoot || !nodePath.isAbsolute(stateRoot) || !isDefined(name)) {
    // oxlint-disable-next-line no-undefined -- The optional status field is absent.
    return undefined;
  }
  const path = nodePath.join(stateRoot, "jobs", id, `${name}.log`);
  try {
    await access(path);
    return path;
  } catch {
    // oxlint-disable-next-line no-undefined -- The optional status field is absent.
    return undefined;
  }
};

const jobIdentity = (value: JsonObject): { id: string; phase: string } => {
  const id = jobIdField(value.id);
  const phase = textField(value.phase, maxTokenLength);
  if (!isDefined(id) || !isDefined(phase)) {
    throw new Error("Telete returned an invalid job record.");
  }
  return { id, phase };
};
const cleanupWarnings = (value: unknown): string[] | undefined => {
  if (Array.isArray(value)) {
    return value.filter((warning): warning is string => typeof warning === "string" && warning.length > 0);
  }
  // oxlint-disable-next-line no-undefined -- A missing cleanup report differs from an empty report.
  return undefined;
};

const snapshot = async (value: JsonObject, stateRoot?: string): Promise<ManagedCiJob> => {
  const { id, phase } = jobIdentity(value);
  const release = objectField(value.release);
  const blocker = objectField(release.blocker);
  const failure = objectField(release.failure);
  const stage = stoppedStage(value);
  const responsibleJob = jobIdField(failure.job) ?? jobIdField(blocker.job) ?? id;
  const actions = actionsFor(value, id, phase);
  return {
    actions,
    blocker: textField(blocker.kind, maxTokenLength) ?? textField(value.wait_reason),
    detail: textField(failure.reason) ?? textField(blocker.reason) ?? textField(value.last_error) ?? textField(value.outcome_message),
    diagnosticPath: textField(failure.diagnostic_path) ?? (await retainedDiagnostic(value, stateRoot, id)),
    id,
    mergeCleanup: cleanupWarnings(value.merge_cleanup),
    mergedCommit: textField(value.merged_commit, maxTokenLength),
    phase,
    releaseCommit: textField(value.release_commit, maxTokenLength) ?? textField(release.candidate_commit, maxTokenLength),
    releaseId: jobIdField(value.release_id) ?? jobIdField(release.id),
    releasePhase: textField(release.phase, maxTokenLength) ?? textField(value.release_phase, maxTokenLength),
    responsibleJob,
    resultRef: textField(value.result_ref),
    resultingCommit: textField(value.resulting_commit, maxTokenLength),
    retryId: jobIdField(release.retry_id),
    stage:
      textField(failure.stage, maxTokenLength) ?? textField(stage.stage, maxTokenLength) ?? textField(value.stopped_phase, maxTokenLength),
    submittedCommit: textField(value.commit, maxTokenLength),
  };
};

const statusValue = async (queue: Readonly<TeleteQueue>, id: string): Promise<JsonObject> => {
  const { value } = await queueCommand(queue, ["status", id]);
  if (value.id !== id) {
    throw new Error("Telete returned a different job than requested.");
  }
  return value;
};

const jobByReference = async (queue: Readonly<TeleteQueue>, reference: string): Promise<ManagedCiJob | undefined> => {
  const { value } = await queueCommand(queue, ["status", "--client-reference", reference]);
  if (value.job === null) {
    // oxlint-disable-next-line no-undefined -- The optional status field is absent.
    return undefined;
  }
  return snapshot(objectField(value.job), textField(value.state_root));
};

const repairDetails = async (queue: Readonly<TeleteQueue>, job: DeepReadonly<ManagedCiJob>): Promise<ManagedCiJob> => {
  const responsible = job.responsibleJob;
  if (!isDefined(responsible) || responsible === job.id || !(job.actions.includes("repair") || job.actions.includes("recover"))) {
    return job;
  }
  const [status] = await Promise.allSettled([statusValue(queue, responsible)]);
  if (status.status !== "fulfilled") {
    return job;
  }
  const details = await snapshot(status.value, textField(status.value.state_root));
  return { ...job, detail: details.detail ?? job.detail, diagnosticPath: details.diagnosticPath, stage: details.stage };
};

const memberIds = (value: unknown): (string | undefined)[] => {
  if (Array.isArray(value)) {
    return value.map((member: unknown) => jobIdField(member));
  }
  return [];
};

const jobStatus = async (queue: Readonly<TeleteQueue>, id: string): Promise<JobStatus> => {
  const value = await statusValue(queue, id);
  const job = await repairDetails(queue, await snapshot(value, textField(value.state_root)));
  return { job, members: memberIds(objectField(value.release).members), retryOf: jobIdField(value.retry_of) };
};

export { jobByReference, jobId, jobIdField, jobIdentity, jobStatus, queueCommand, snapshot, succeeded, terminal, textField };
export type { TeleteQueue };
