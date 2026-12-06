import type { AshtrayChange, AshtrayDraft } from "#src/shared/ashtray";
import type { ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import type { AshtrayChat } from "#src/shared/rpc";
import type { Attempt } from "./managed-attempt";
import type { ProjectScope } from "./telete-project";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";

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

const savedChat = (value: unknown): value is AshtrayChat | null =>
  value === null ||
  (isJsonObject(value) &&
    (value.draft === null || draft(value.draft)) &&
    optionalFields(value, ["error", "clientId"], "string") &&
    (!isDefined(value.implementationClientIds) || strings(value.implementationClientIds)) &&
    (!isDefined(value.permissions) ||
      value.permissions === "ask" ||
      value.permissions === "read-only" ||
      value.permissions === "full-access") &&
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
      "diagnosticPath",
      "detail",
    ],
    "string",
  ) &&
  (!isDefined(value.mergeCleanup) || strings(value.mergeCleanup));

const phases = new Set(["creating", "implementing", "preparing", "submitting", "observing", "skipped", "failed"]);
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
  optionalFields(value, ["prepared", "submissionStarted", "preparationFailed", "cleanupComplete"], "boolean") &&
  (!isDefined(value.env) || (isJsonObject(value.env) && Object.values(value.env).every((field) => typeof field === "string")));

export { savedAttempt, savedChat };
