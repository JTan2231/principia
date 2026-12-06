import { dirname, isAbsolute, join } from "node:path";
import { access } from "node:fs/promises";
import type { ManagedCiAction, ManagedCiJob } from "../shared/managed-ci";
import { isJsonObject } from "./private-json";
import { commandError, readObject, runCommand } from "./telete-runtime";

export const jobId = /^[A-Za-z0-9_-]{1,128}$/u;

type JsonObject = Record<string, unknown>;

type TeleteResponse = { value: JsonObject; error?: Error };

export type TeleteQueue = { binary: string; config: string; env?: Record<string, string> };

export function textField(value: unknown, max = 2048): string | undefined {
  return typeof value === "string" && value ? value.slice(0, max) : undefined;
}

export function jobIdField(value: unknown): string | undefined {
  return typeof value === "string" && jobId.test(value) ? value : undefined;
}

function objectField(value: unknown): JsonObject {
  return isJsonObject(value) ? value : {};
}

export async function queueCommand(queue: TeleteQueue, args: string[], mutation = false): Promise<TeleteResponse> {
  const operation = args[0] ?? "command";
  const result = await runCommand(queue.binary, ["--config", queue.config, "--json", ...args], {
    // An installation can replace the running app's working directory.
    cwd: dirname(queue.config), env: queue.env, timeout: mutation ? 30_000 : 8000,
  });
  const error = result.error ? commandError(result, `Telete ${operation} failed or timed out.`) : undefined;
  if (error && (!mutation || !result.stdout.trim())) throw error;
  try {
    return { value: readObject(result.stdout), error };
  } catch (parseError) {
    throw error ?? parseError;
  }
}

function actionsFor(value: JsonObject, release: JsonObject, id: string, phase: string): ManagedCiAction[] {
  const actions: ManagedCiAction[] = ["refresh"];
  if (phase === "awaiting_repair" || release.next_action === "repair") actions.push("repair");
  if (phase === "blocked" || release.next_action === "recover") actions.push("recover");
  if (release.next_action === "merge" || (phase === "waiting_merge" && value.merge_requested !== true)) actions.push("merge");
  if (release.next_action === "retry") actions.push("retry");
  if (!terminal(phase) && value.cancel_requested !== true && (release.id === undefined || Array.isArray(release.members) && release.members.includes(id))) {
    actions.push("cancel");
  }
  return actions;
}

export function terminal(phase: string): boolean {
  return phase === "failed" || phase === "succeeded" || phase === "cancelled";
}

export function succeeded(job: ManagedCiJob): boolean {
  return job.phase === "succeeded" && (job.releasePhase === undefined || job.releasePhase === "succeeded");
}

const stageByPhase: Record<string, string> = {
  fixing: "fix", analyzing: "analyze", checking: "check", repairing: "repair", composing: "compose",
  repairing_merge: "merge_repair", checking_release: "release_check", repairing_release: "release_repair",
  preparing: "prepare", merging: "merge", deploying: "deploy",
};

function stoppedStage(value: JsonObject) {
  if (!Array.isArray(value.stages)) return {};
  const phase = textField(value.stopped_phase) ?? textField(objectField(value.operation).phase);
  const stage = phase && stageByPhase[phase];
  const stages = value.stages.filter(isJsonObject);
  return stages.find(entry => entry.status === "unresolved") ?? stages.find(entry => entry.stage === stage) ??
    stages.findLast(entry => entry.status === "failed") ?? {};
}

async function retainedDiagnostic(value: JsonObject, stateRoot: string | undefined, id: string) {
  const stage = stoppedStage(value);
  const operation = objectField(value.operation);
  const name = jobIdField(operation.name) ?? jobIdField(stage.operation);
  if (!stateRoot || !isAbsolute(stateRoot) || !name) return null;
  const path = join(stateRoot, "jobs", id, `${name}.log`);
  return access(path).then(() => path, () => null);
}

export async function snapshot(value: JsonObject, stateRoot?: string): Promise<ManagedCiJob> {
  const id = jobIdField(value.id);
  const phase = textField(value.phase, 128);
  if (!id || !phase) throw new Error("Telete returned an invalid job record.");
  const release = objectField(value.release);
  const blocker = objectField(release.blocker);
  const failure = objectField(release.failure);
  const stage = stoppedStage(value);
  const responsibleJob = jobIdField(failure.job) ?? jobIdField(blocker.job) ?? id;
  const actions = actionsFor(value, release, id, phase);
  return {
    id, phase, submittedCommit: textField(value.commit, 128), resultingCommit: textField(value.resulting_commit, 128),
    resultRef: textField(value.result_ref), releaseId: jobIdField(value.release_id) ?? jobIdField(release.id),
    releasePhase: textField(release.phase, 128) ?? textField(value.release_phase, 128),
    releaseCommit: textField(value.release_commit, 128) ?? textField(release.candidate_commit, 128),
    mergedCommit: textField(value.merged_commit, 128),
    mergeCleanup: Array.isArray(value.merge_cleanup) ? value.merge_cleanup.filter((warning): warning is string =>
      typeof warning === "string" && warning.length > 0) : undefined,
    retryId: jobIdField(release.retry_id), blocker: textField(blocker.kind, 128) ?? textField(value.wait_reason), responsibleJob,
    stage: textField(failure.stage, 128) ?? textField(stage.stage, 128) ?? textField(value.stopped_phase, 128),
    diagnosticPath: textField(failure.diagnostic_path) ?? await retainedDiagnostic(value, stateRoot, id) ?? undefined,
    detail: textField(failure.reason) ?? textField(blocker.reason) ?? textField(value.last_error) ?? textField(value.outcome_message),
    actions,
  };
}

async function statusValue(queue: TeleteQueue, id: string): Promise<JsonObject> {
  const { value } = await queueCommand(queue, ["status", id]);
  if (value.id !== id) throw new Error("Telete returned a different job than requested.");
  return value;
}

export async function jobByReference(queue: TeleteQueue, reference: string): Promise<ManagedCiJob | undefined> {
  const { value } = await queueCommand(queue, ["status", "--client-reference", reference]);
  if (value.job === null) return undefined;
  return snapshot(objectField(value.job), textField(value.state_root));
}

export async function jobStatus(queue: TeleteQueue, id: string) {
  const value = await statusValue(queue, id);
  const job = await snapshot(value, textField(value.state_root));
  const responsible = job.responsibleJob;
  if (responsible && responsible !== id && (job.actions.includes("repair") || job.actions.includes("recover"))) {
    const blocker = await statusValue(queue, responsible).catch(() => null);
    if (blocker) {
      const details = await snapshot(blocker, textField(blocker.state_root));
      job.stage = details.stage;
      job.diagnosticPath = details.diagnosticPath;
      job.detail = details.detail ?? job.detail;
    }
  }
  const { members } = objectField(value.release);
  return { job, retryOf: jobIdField(value.retry_of), members: Array.isArray(members) ? members.map(member => jobIdField(member)) : [] };
}

export async function linkedRetry(queue: TeleteQueue, id: string, members: (string | undefined)[], retryId: string) {
  const retry = await jobStatus(queue, retryId);
  if (retry.retryOf === id) return retry.job;
  const index = members.indexOf(id);
  const next = retry.members[index];
  if (next && next !== retryId) {
    const candidate = await jobStatus(queue, next).catch(() => null);
    if (candidate?.retryOf === id) return candidate.job;
  }
  // Compacted releases can lose earlier member markers and shift the reported positions.
  const nearby = retry.members.slice(Math.max(0, index - 2), index === -1 ? 4 : index + 3)
    .filter((member): member is string => member !== undefined && member !== next && member !== retryId);
  const retained = await Promise.all(nearby.map(member => jobStatus(queue, member).catch(() => null)));
  const found = retained.find(member => member?.retryOf === id);
  if (!found) throw new Error("Telete’s linked retry member is no longer available.");
  return found.job;
}
