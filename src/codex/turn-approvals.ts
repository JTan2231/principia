import type { ApprovalRequest } from "../shared/rpc";
import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { CommandExecutionRequestApprovalResponse } from "./generated/v2/CommandExecutionRequestApprovalResponse";
import type { FileChangeRequestApprovalResponse } from "./generated/v2/FileChangeRequestApprovalResponse";
import type { McpServerElicitationRequestResponse } from "./generated/v2/McpServerElicitationRequestResponse";
import type { PermissionsRequestApprovalResponse } from "./generated/v2/PermissionsRequestApprovalResponse";
import type { ApprovalItem, ServerRequest } from "./service-types";
import { isObject } from "./transport";

export function rejectServerRequest(message: ServerRequest): void {
  switch (message.method) {
    case "item/commandExecution/requestApproval":
      message.respond({ result: { decision: "decline" } satisfies CommandExecutionRequestApprovalResponse });
      break;
    case "item/fileChange/requestApproval":
      message.respond({ result: { decision: "decline" } satisfies FileChangeRequestApprovalResponse });
      break;
    case "item/permissions/requestApproval":
      message.respond({ result: { permissions: {}, scope: "turn" } satisfies PermissionsRequestApprovalResponse });
      break;
    case "mcpServer/elicitation/request":
      message.respond({ result: { action: "cancel", content: null, _meta: null } satisfies McpServerElicitationRequestResponse });
      break;
    case "applyPatchApproval":
    case "execCommandApproval":
      message.respond({ result: { decision: "abort" } satisfies ApplyPatchApprovalResponse });
      break;
    default:
      message.respond({ error: { code: -32_601, message: "Method not found" } });
  }
}

function commandApproval(
  params: Record<string, unknown>, item: ApprovalItem | undefined, id: string, reason: string | undefined,
): ApprovalRequest | undefined {
  if (Array.isArray(params.availableDecisions) && !params.availableDecisions.includes("accept")) return undefined;
  const network = params.networkApprovalContext;
  if (isObject(network) && typeof network.host === "string") {
    const detail = typeof network.protocol === "string" ? `${network.host} (${network.protocol})` : network.host;
    return { id, kind: "network", detail, reason };
  }
  const terminal = params.kind === "writeStdin";
  const detail = typeof params.command === "string" ? params.command
    : !terminal && item?.type === "commandExecution" ? item.command : undefined;
  if (!detail?.trim()) return undefined;
  const cwd = typeof params.cwd === "string" ? params.cwd : item?.type === "commandExecution" ? item.cwd : undefined;
  return { id, kind: terminal ? "terminal" : "command", detail, cwd, reason };
}

export function makeApprovalRequest(
  method: string, params: Record<string, unknown>, item: ApprovalItem | undefined,
): ApprovalRequest | undefined {
  const id = crypto.randomUUID();
  const reason = typeof params.reason === "string" ? params.reason : undefined;
  if (method === "item/commandExecution/requestApproval") return commandApproval(params, item, id, reason);
  if (method !== "item/fileChange/requestApproval" || item?.type !== "fileChange" || item.changes.length === 0) return undefined;
  const detail = item.changes.map(({ path, kind, diff }) => {
    const target = kind.type === "update" && kind.move_path ? `${path} → ${kind.move_path}` : path;
    return `${target}\n${diff}`;
  }).join("\n\n");
  return { id, kind: "file", detail, reason };
}
