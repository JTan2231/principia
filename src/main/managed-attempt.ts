import type { ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectScope } from "./telete-project";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { managedCiPhases } from "#src/shared/managed-ci";

interface Attempt {
  status: ManagedCiSummary;
  scope: ProjectScope;
  common: string;
  primary: string;
  base?: string;
  prepared?: boolean;
  env?: Record<string, string>;
  submissionStartedAt?: number;
  preparationFailed?: boolean;
  cleanupComplete?: boolean;
}

const message = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Managed CI could not complete the operation.";
};

const updateStatus = (record: Attempt, patch: DeepReadonly<Partial<ManagedCiSummary>>): void => {
  record.status = { ...record.status, ...patch };
};

type Fields = Readonly<Record<string, unknown>>;

const textFields = (value: Fields, fields: readonly string[]): boolean => fields.every((field) => typeof value[field] === "string");

const optionalFields = (value: Fields, fields: readonly string[], kind: "string" | "boolean" | "number"): boolean =>
  fields.every((field) => !isDefined(value[field]) || typeof value[field] === kind);

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((field: unknown) => typeof field === "string");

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

const decodeAttempt = (id: string, value: unknown): Attempt => {
  if (!isJsonObject(value) || !isJsonObject(value.status) || !optionalFields(value, ["submissionStarted"], "boolean")) {
    throw new Error(invalidAttempt);
  }
  const { status, submissionStarted, ...fields } = value;
  const record: unknown = { ...fields, status: { ...status, phase: currentPhase(status.phase, submissionStarted) } };
  if (!savedAttempt(record) || record.status.clientId !== id) {
    throw new Error(invalidAttempt);
  }
  if (record.status.phase === "awaitingReceipt") {
    record.status.actions = record.status.actions.filter((action) => action !== "submit");
  }
  return record;
};

const attemptId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;

export { attemptId, decodeAttempt, message, updateStatus, type Attempt };
