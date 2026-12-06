import type { ApplyPatchApprovalResponse } from "./generated/ApplyPatchApprovalResponse";
import type { CommandExecutionRequestApprovalResponse } from "./generated/v2/CommandExecutionRequestApprovalResponse";
import type { FileChangeRequestApprovalResponse } from "./generated/v2/FileChangeRequestApprovalResponse";
import type { McpServerElicitationRequestResponse } from "./generated/v2/McpServerElicitationRequestResponse";
import type { PermissionsRequestApprovalResponse } from "./generated/v2/PermissionsRequestApprovalResponse";
import type { ServerRequest } from "./service-types";
import { nullable } from "./protocol-fields";

const METHOD_NOT_FOUND = -32_601;
const denied = {
  applyPatchApproval: { decision: "abort" } satisfies ApplyPatchApprovalResponse,
  execCommandApproval: { decision: "abort" } satisfies ApplyPatchApprovalResponse,
  "item/commandExecution/requestApproval": { decision: "decline" } satisfies CommandExecutionRequestApprovalResponse,
  "item/fileChange/requestApproval": { decision: "decline" } satisfies FileChangeRequestApprovalResponse,
  "item/permissions/requestApproval": { permissions: {}, scope: "turn" } satisfies PermissionsRequestApprovalResponse,
  "mcpServer/elicitation/request": {
    _meta: nullable(),
    action: "cancel",
    content: nullable(),
  } satisfies McpServerElicitationRequestResponse,
};
const rejectedRequests: ReadonlyMap<string, unknown> = new Map(Object.entries(denied));
const rejectServerRequest = (message: ServerRequest): void => {
  if (rejectedRequests.has(message.method)) {
    message.respond({ result: rejectedRequests.get(message.method) });
  } else {
    message.respond({ error: { code: METHOD_NOT_FOUND, message: "Method not found" } });
  }
};

export { rejectServerRequest };
