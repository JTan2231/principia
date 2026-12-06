import type { ApprovalItem, ServerRequest } from "./service-types";
import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileUpdateChange } from "./generated/v2/FileUpdateChange";
import type { ApprovalRequest } from "#src/shared/rpc";
import type { CommandExecutionRequestApprovalResponse } from "./generated/v2/CommandExecutionRequestApprovalResponse";
import type { FileChangeRequestApprovalResponse } from "./generated/v2/FileChangeRequestApprovalResponse";
import type { McpServerElicitationRequestResponse } from "./generated/v2/McpServerElicitationRequestResponse";
import type { PermissionsRequestApprovalResponse } from "./generated/v2/PermissionsRequestApprovalResponse";
import { hasText } from "#src/shared/text";
import { isObject } from "./transport";

const METHOD_NOT_FOUND = -32_601;
const denied = {
  applyPatchApproval: { decision: "abort" } satisfies ApplyPatchApprovalResponse,
  execCommandApproval: { decision: "abort" } satisfies ApplyPatchApprovalResponse,
  "item/commandExecution/requestApproval": { decision: "decline" } satisfies CommandExecutionRequestApprovalResponse,
  "item/fileChange/requestApproval": { decision: "decline" } satisfies FileChangeRequestApprovalResponse,
  "item/permissions/requestApproval": { permissions: {}, scope: "turn" } satisfies PermissionsRequestApprovalResponse,
  "mcpServer/elicitation/request": { _meta: null, action: "cancel", content: null } satisfies McpServerElicitationRequestResponse,
};
const rejectedRequests: ReadonlyMap<string, unknown> = new Map(Object.entries(denied));
const rejectServerRequest = (message: ServerRequest): void => {
  if (rejectedRequests.has(message.method)) {
    message.respond({ result: rejectedRequests.get(message.method) });
  } else {
    message.respond({ error: { code: METHOD_NOT_FOUND, message: "Method not found" } });
  }
};

type ApprovalParams = Readonly<Record<string, unknown>>;
type CommandItem = Extract<ApprovalItem, { type: "commandExecution" }>;
const textField = (value: unknown): string | undefined => {
  if (typeof value === "string") {
    return value;
  }
  return undefined;
};
const commandApproval = (
  params: ApprovalParams,
  item: DeepReadonly<CommandItem> | undefined,
  common: Readonly<Pick<ApprovalRequest, "id" | "reason">>,
): ApprovalRequest | undefined => {
  const cwd = textField(params.cwd) ?? item?.cwd;
  const command = textField(params.command);
  if (params.kind === "writeStdin") {
    if (hasText(command?.trim())) {
      return { ...common, cwd, detail: command, kind: "terminal" };
    }
    return undefined;
  }
  const detail = command ?? item?.command;
  if (hasText(detail?.trim())) {
    return { ...common, cwd, detail, kind: "command" };
  }
  return undefined;
};

const networkApprovalDetail = (network: Readonly<Record<string, unknown>> & { readonly host: string }): string => {
  if (typeof network.protocol === "string") {
    return `${network.host} (${network.protocol})`;
  }
  return network.host;
};

const fileDetail = ({ path, kind, diff }: DeepReadonly<FileUpdateChange>): string => {
  if (kind.type === "update" && hasText(kind.move_path)) {
    return `${path} → ${kind.move_path}\n${diff}`;
  }
  return `${path}\n${diff}`;
};

const makeApprovalRequest = (method: string, params: ApprovalParams, item: DeepReadonly<ApprovalItem> | undefined): ApprovalRequest | undefined => {
  const common = { id: crypto.randomUUID(), reason: textField(params.reason) };
  if (method === "item/commandExecution/requestApproval") {
    if (Array.isArray(params.availableDecisions) && !params.availableDecisions.includes("accept")) {
      return undefined;
    }
    const network = params.networkApprovalContext;
    if (isObject(network) && typeof network.host === "string") {
      return { ...common, detail: networkApprovalDetail({host: network.host, protocol: network.protocol}), kind: "network" };
    }
    if (item?.type === "commandExecution") {
      return commandApproval(params, item, common);
    }
    return commandApproval(params, undefined, common);
  }
  if (method === "item/fileChange/requestApproval" && item?.type === "fileChange" && item.changes.length > 0) {
    return { ...common, detail: item.changes.map(fileDetail).join("\n\n"), kind: "file" };
  }
  return undefined;
};

export { makeApprovalRequest, rejectServerRequest };
