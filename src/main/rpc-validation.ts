import type { ManagedCiScope } from "#src/shared/managed-ci";
import { isDefined } from "#src/shared/optional";
import { isJsonObject } from "./private-json";
import { isModelSpeed } from "#src/shared/model-speed";

const maxMessageLength = 65_536;
const maxIdentifierLength = 128;
const maxLabelLength = 256;
const maxSettingLength = 64;
const maxCursorLength = 8192;
const maxPathLength = 4096;

const text: (value: unknown, field: string, max: number) => asserts value is string = (value, field, max) => {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`Enter a valid ${field}.`);
  }
};

const validateThread = ({ threadId }: { readonly threadId: string }): void => {
  text(threadId, "chat ID", maxIdentifierLength);
};

const validatePage = (cursor: string | undefined): void => {
  if (isDefined(cursor)) {
    text(cursor, "page cursor", maxCursorLength);
  }
};

const validateCiScope: (scope: unknown) => asserts scope is ManagedCiScope | undefined = (scope) => {
  if (!isDefined(scope)) {
    return;
  }
  if (!isJsonObject(scope)) {
    throw new Error("Select a valid Telete workflow.");
  }
  text(scope.id, "workflow ID", maxIdentifierLength);
  text(scope.label, "workflow label", maxLabelLength);
  text(scope.config, "configuration path", maxPathLength);
  text(scope.fingerprint, "workflow fingerprint", maxLabelLength);
  if (scope.endpoint !== "check" && scope.endpoint !== "installation" && scope.endpoint !== "deployment") {
    throw new Error("Select a workflow with a valid CI endpoint.");
  }
};

const validatePermissions = (permissions: unknown): void => {
  if (isDefined(permissions) && permissions !== "read-only" && permissions !== "ask" && permissions !== "full-access") {
    throw new Error("Select a permissions mode.");
  }
};

const validateChatType = (type: unknown): void => {
  if (isDefined(type) && type !== "chat" && type !== "ashtray" && type !== "ashtray-observation") {
    throw new Error("Select a chat type.");
  }
};

const validateChatDefaults = (params: unknown): void => {
  if (!isJsonObject(params)) {
    throw new TypeError("Enter valid chat settings.");
  }
  if (isDefined(params.model)) {
    text(params.model, "model", maxLabelLength);
  }
  if (isDefined(params.effort)) {
    text(params.effort, "reasoning effort", maxSettingLength);
  }
  if (isDefined(params.speed) && !isModelSpeed(params.speed)) {
    throw new Error("Select a valid model speed.");
  }
  validateChatType(params.type);
  validatePermissions(params.permissions);
};

const validateApprovalDecision = (decision: unknown): void => {
  if (decision !== "accept" && decision !== "decline") {
    throw new Error("Select an approval decision.");
  }
};

const commentLength = (comment: unknown): number => {
  if (
    !isJsonObject(comment) ||
    typeof comment.connectionId !== "number" ||
    !Number.isSafeInteger(comment.connectionId) ||
    comment.connectionId <= 0
  ) {
    throw new Error("Select a valid draft connection.");
  }
  text(comment.text, "connection comment", maxMessageLength);
  return comment.text.length;
};

const validateConnectionComments = (value: unknown): void => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Enter at least one connection comment.");
  }
  let length = 0;
  const comments: unknown[] = value;
  for (const comment of comments) {
    length += commentLength(comment);
    if (length > maxMessageLength) {
      throw new Error("Use at most 65,536 characters across all connection comments.");
    }
  }
};

export {
  maxIdentifierLength,
  maxLabelLength,
  maxMessageLength,
  maxPathLength,
  maxSettingLength,
  text,
  validateApprovalDecision,
  validateChatDefaults,
  validateChatType,
  validateCiScope,
  validateConnectionComments,
  validatePage,
  validatePermissions,
  validateThread,
};
