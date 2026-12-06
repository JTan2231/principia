import type { ApprovalItem } from "./service-types";
import type { ApprovalRequest } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileUpdateChange } from "./generated/v2/FileUpdateChange";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { optional } from "./protocol-fields";

type ApprovalParams = Readonly<Record<string, unknown>>;
type CommandItem = Extract<ApprovalItem, { type: "commandExecution" }>;
const textField = (value: unknown): string | undefined => {
  if (typeof value === "string") {
    return value;
  }
  return optional();
};
const commandApproval = (
  params: ApprovalParams,
  common: Readonly<Pick<ApprovalRequest, "id" | "reason">>,
  item?: DeepReadonly<CommandItem>,
): ApprovalRequest | undefined => {
  const cwd = textField(params.cwd) ?? item?.cwd;
  const command = textField(params.command);
  if (params.kind === "writeStdin") {
    if (hasText(command?.trim())) {
      return { ...common, cwd, detail: command, kind: "terminal" };
    }
    return optional();
  }
  const detail = command ?? item?.command;
  if (hasText(detail?.trim())) {
    return { ...common, cwd, detail, kind: "command" };
  }
  return optional();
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

const commandRequest = (
  params: ApprovalParams,
  common: Readonly<Pick<ApprovalRequest, "id" | "reason">>,
  item?: DeepReadonly<ApprovalItem>,
): ApprovalRequest | undefined => {
  if (Array.isArray(params.availableDecisions) && !params.availableDecisions.includes("accept")) {
    return optional();
  }
  const network = params.networkApprovalContext;
  if (isObject(network) && typeof network.host === "string") {
    return { ...common, detail: networkApprovalDetail({ host: network.host, protocol: network.protocol }), kind: "network" };
  }
  if (item?.type === "commandExecution") {
    return commandApproval(params, common, item);
  }
  return commandApproval(params, common);
};

const makeApprovalRequest = (
  method: string,
  params: ApprovalParams,
  item: DeepReadonly<ApprovalItem> | undefined,
): ApprovalRequest | undefined => {
  const common = { id: crypto.randomUUID(), reason: textField(params.reason) };
  if (method === "item/commandExecution/requestApproval") {
    return commandRequest(params, common, item);
  }
  if (method === "item/fileChange/requestApproval" && item?.type === "fileChange" && item.changes.length > 0) {
    return { ...common, detail: item.changes.map(fileDetail).join("\n\n"), kind: "file" };
  }
  return optional();
};

export { makeApprovalRequest };
