import type { AshtrayChange, AshtrayDraft, AshtrayObservation, AshtrayObservationConnection } from "#src/shared/ashtray";
import type { AshtrayChat } from "#src/shared/rpc";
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
    (!isDefined(value.projectId) || value.projectId === null || (typeof value.projectId === "string" && value.projectId.length > 0)) &&
    (!isDefined(value.draftSource) || source(value.draftSource)) &&
    optionalFields(value, ["error", "clientId"], "string") &&
    (value.approvedDraftName === null || optionalFields(value, ["approvedDraftName"], "string")) &&
    (!isDefined(value.implementationClientIds) || strings(value.implementationClientIds)) &&
    permissionMode(value.permissions) && permissionMode(value.originalDraftPermissions) &&
    optionalFields(value, ["canRetrySave"], "boolean"));

export { savedChat };
