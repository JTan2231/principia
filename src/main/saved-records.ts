import type { AshtrayChange, AshtrayDraft, AshtrayObservation, AshtrayObservationConnection } from "#src/shared/ashtray";
import type { ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";
import { readFile, readdir, rm } from "node:fs/promises";
import type { AshtrayChat } from "#src/shared/rpc";
import type { Attempt } from "./managed-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectScope } from "./telete-project";
import { isDefined } from "#src/shared/optional";
import { managedCiPhases } from "#src/shared/managed-ci";
import nodePath from "node:path";

type Fields = Readonly<Record<string, unknown>>;

const textFields = (value: Fields, fields: readonly string[]): boolean => fields.every((field) => typeof value[field] === "string");

const optionalFields = (value: Fields, fields: readonly string[], kind: "string" | "boolean" | "number"): boolean =>
  fields.every((field) => !isDefined(value[field]) || typeof value[field] === kind);

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((field: unknown) => typeof field === "string");

const pairSize = 2;
const change = (value: unknown): value is AshtrayChange =>
  isJsonObject(value) &&
  typeof value.id === "number" &&
  strings(value.pair) &&
  value.pair.length === pairSize &&
  (value.kind === "addition" || value.kind === "removal" || value.kind === "modification") &&
  textFields(value, ["layer", "text", "references"]);

const draft = (value: unknown): value is AshtrayDraft =>
  isJsonObject(value) &&
  typeof value.name === "string" &&
  strings(value.layers) &&
  strings(value.systems) &&
  Array.isArray(value.changes) &&
  value.changes.every(change);

const observationConnection = (value: unknown): value is AshtrayObservationConnection =>
  isJsonObject(value) &&
  typeof value.id === "number" &&
  Number.isSafeInteger(value.id) &&
  value.id > 0 &&
  strings(value.pair) &&
  value.pair.length === pairSize &&
  textFields(value, ["description", "layer"]);

const observation = (value: unknown): value is AshtrayObservation => {
  if (!isJsonObject(value) || typeof value.name !== "string" ||
    !strings(value.systems) || !strings(value.layers) || value.layers.length === 0 ||
    !isJsonObject(value.matrices) || !Array.isArray(value.connections)) {
    return false;
  }
  const { layers, matrices, systems } = value;
  return layers.every(layer => Object.hasOwn(matrices, layer) && typeof matrices[layer] === "string") &&
    value.connections.every((entry: unknown) => observationConnection(entry) &&
      layers.includes(entry.layer) && entry.pair.every(system => systems.includes(system)));
};

const source = (value: unknown): boolean => isJsonObject(value) && textFields(value, ["threadId", "turnId"]);

const ashtrayPayload = (value: Fields): boolean => {
  if (value.type === "ashtray-observation") {
    return value.draft === null && (!isDefined(value.observation) ||
      (observation(value.observation) && source(value.draftSource))) &&
      !isDefined(value.implementationClientIds) && !isDefined(value.approvedDraftName);
  }
  return !isDefined(value.type) && !isDefined(value.observation) && (value.draft === null || draft(value.draft));
};

const permissionMode = (value: unknown): boolean =>
  !isDefined(value) || value === "ask" || value === "read-only" || value === "full-access";

const savedChat = (value: unknown): value is AshtrayChat | null =>
  value === null ||
  (isJsonObject(value) &&
    ashtrayPayload(value) &&
    (!isDefined(value.draftSource) || source(value.draftSource)) &&
    optionalFields(value, ["error", "clientId"], "string") &&
    (value.approvedDraftName === null || optionalFields(value, ["approvedDraftName"], "string")) &&
    (!isDefined(value.implementationClientIds) || strings(value.implementationClientIds)) &&
    permissionMode(value.permissions) && permissionMode(value.originalDraftPermissions) &&
    optionalFields(value, ["canRetrySave"], "boolean"));

const endpoint = (value: unknown): boolean => value === "check" || value === "deployment" || value === "installation";

const scope = (value: unknown): value is ProjectScope =>
  isJsonObject(value) &&
  endpoint(value.endpoint) &&
  typeof value.cleanup === "boolean" &&
  textFields(value, ["id", "label", "config", "fingerprint", "repository", "worktreeParent"]) &&
  optionalFields(value, ["preflight", "prepare"], "string");

const actions = new Set(["refresh", "submit", "repair", "recover", "merge", "retry", "cancel"]);
const hasActions = (value: unknown): boolean => strings(value) && value.every((action) => actions.has(action));

const job = (value: unknown): value is ManagedCiJob =>
  isJsonObject(value) &&
  hasActions(value.actions) &&
  textFields(value, ["id", "phase"]) &&
  optionalFields(value, ["observedAt"], "number") &&
  optionalFields(
    value,
    [
      "submittedCommit",
      "resultingCommit",
      "resultRef",
      "releaseId",
      "releasePhase",
      "releaseCommit",
      "mergedCommit",
      "retryId",
      "blocker",
      "responsibleJob",
      "stage",
      "operation",
      "releaseStage",
      "releaseOperation",
      "diagnosticPath",
      "detail",
    ],
    "string",
  ) &&
  (!isDefined(value.mergeCleanup) || strings(value.mergeCleanup));

const phases = new Set<string>(managedCiPhases);
const summary = (value: unknown): value is ManagedCiSummary =>
  isJsonObject(value) &&
  typeof value.created === "number" &&
  endpoint(value.endpoint) &&
  typeof value.phase === "string" &&
  phases.has(value.phase) &&
  hasActions(value.actions) &&
  textFields(value, ["threadId", "clientId", "repository", "scope", "config", "worktree"]) &&
  optionalFields(value, ["error", "warning", "commit"], "string") &&
  optionalFields(value, ["lastChecked"], "number") &&
  optionalFields(value, ["unavailable"], "boolean") &&
  (!isDefined(value.job) || job(value.job)) &&
  (!isDefined(value.previousJobs) || (Array.isArray(value.previousJobs) && value.previousJobs.every(job)));

const savedAttempt = (value: unknown): value is Attempt =>
  isJsonObject(value) &&
  summary(value.status) &&
  scope(value.scope) &&
  textFields(value, ["primary", "common"]) &&
  optionalFields(value, ["base"], "string") &&
  optionalFields(value, ["submissionStartedAt"], "number") &&
  optionalFields(value, ["prepared", "preparationFailed", "cleanupComplete"], "boolean") &&
  (!isDefined(value.env) || (isJsonObject(value.env) && Object.values(value.env).every((field) => typeof field === "string")));

const currentPhase = (phase: unknown, submissionStarted: unknown): unknown => {
  if (phase !== "submitting") {
    return phase;
  }
  if (submissionStarted === true) {
    return "awaitingReceipt";
  }
  return "readyToSubmit";
};

const invalidAttempt = "The saved managed CI attempt has an invalid format.";

const decodeAttempt = (value: unknown): Attempt => {
  if (!isJsonObject(value) || !isJsonObject(value.status) || !optionalFields(value, ["submissionStarted"], "boolean")) {
    throw new Error(invalidAttempt);
  }
  const { status, submissionStarted, ...fields } = value;
  const record: unknown = { ...fields, status: { ...status, phase: currentPhase(status.phase, submissionStarted) } };
  if (!savedAttempt(record)) {
    throw new Error(invalidAttempt);
  }
  if (record.status.phase === "awaitingReceipt") {
    record.status.actions = record.status.actions.filter((action) => action !== "submit");
  }
  return record;
};

const attemptId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;

const attemptPaths = (directory: string, id: string): Readonly<{ config: string; observer: string; record: string; report: string }> => ({
  config: nodePath.join(directory, `${id}.config.json`),
  observer: nodePath.join(directory, `${id}.observer.json`),
  record: nodePath.join(directory, `${id}.json`),
  report: nodePath.join(directory, `${id}.report.json`),
});

const readAttempts = async (directory: string): Promise<(readonly [string, Attempt])[]> => {
  const files = await readdir(directory).catch((error: unknown) => {
    if (!isMissingFile(error)) {
      throw error;
    }
    return [];
  });
  const ids = files.filter((file) => file.endsWith(".json")).map((file) => nodePath.basename(file, ".json"));
  return Promise.all(ids.filter((id) => attemptId.test(id)).map(async (id) => {
    const contents = await readFile(attemptPaths(directory, id).record, "utf8");
    return [id, decodeAttempt(JSON.parse(contents))] as const;
  }));
};

const saveAttempt = async (directory: string, record: DeepReadonly<Attempt>): Promise<void> =>
  writePrivateJson(attemptPaths(directory, record.status.clientId).record, record);

const removeAttempt = async (directory: string, id: string): Promise<void> => {
  const paths = attemptPaths(directory, id);
  await Promise.all(Object.values(paths).map(async (path) => rm(path, { force: true })));
};

export { attemptId, attemptPaths, readAttempts, removeAttempt, saveAttempt, savedChat };
