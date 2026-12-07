import { nullable, optional } from "./protocol-fields";
import type { ApprovalRequest } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileSystemSandboxEntry } from "./generated/v2/FileSystemSandboxEntry";
import type { GrantedPermissionProfile } from "./generated/v2/GrantedPermissionProfile";
import type { ServerRequest } from "./service-types";
import { isDefined } from "#src/shared/optional";
import { isObject } from "./rpc-requests";
import nodePath from "node:path";

interface PendingReportApproval {
  readonly message: DeepReadonly<ServerRequest>;
  readonly request: ApprovalRequest;
  readonly permissions: GrantedPermissionProfile;
}

const isSafePath = (path: unknown): path is string =>
  typeof path === "string" && nodePath.isAbsolute(path) && !/[\p{Cc}\u2028\u2029]/u.test(path);

const isReadEntry = (entry: unknown): entry is FileSystemSandboxEntry & {
  readonly path: { readonly type: "path"; readonly path: string };
} => isObject(entry) && entry.access === "read" && isObject(entry.path) &&
  entry.path.type === "path" && isSafePath(entry.path.path);

const present = <Value>(value: Value): value is NonNullable<Value> => isDefined(value) && value !== nullable();

const reasonText = (reason: unknown): string | undefined => {
  if (typeof reason === "string") {
    return reason;
  }
  return optional();
};

const includesRead = (read: Readonly<{ length: number }> | undefined, entries: Readonly<{ length: number }> | undefined): boolean =>
  (read?.length ?? 0) > 0 || (entries?.length ?? 0) > 0;

const readOnly = (permissions: unknown): GrantedPermissionProfile["fileSystem"] => {
  if (!isObject(permissions) || present(permissions.network) || !isObject(permissions.fileSystem)) {
    return optional();
  }
  const { read, write, entries, globScanMaxDepth } = permissions.fileSystem;
  if (
    (present(read) && !(Array.isArray(read) && read.every((path: unknown) => isSafePath(path)))) ||
    (present(write) && !(Array.isArray(write) && write.length === 0)) ||
    (present(entries) && !(Array.isArray(entries) && entries.every((entry: unknown) => isReadEntry(entry)))) ||
    present(globScanMaxDepth)
  ) {
    return optional();
  }
  if (!includesRead(read ?? optional(), entries ?? optional())) {
    return optional();
  }
  return { entries: entries ?? optional(), read: nullable(read), write: nullable() };
};

const pendingReportApproval = (
  message: DeepReadonly<ServerRequest>,
  params: Readonly<Record<string, unknown>>,
): PendingReportApproval | undefined => {
  if (message.method !== "item/permissions/requestApproval" || present(params.environmentId)) {
    return optional();
  }
  const fileSystem = readOnly(params.permissions);
  if (!fileSystem) {
    return optional();
  }
  const paths = [...fileSystem.read ?? []];
  for (const { path } of fileSystem.entries ?? []) {
    if (path.type === "path") {
      paths.push(path.path);
    }
  }
  return {
    message,
    permissions: { fileSystem },
    request: {
      detail: ["Read access for this report", ...paths].join("\n"),
      id: crypto.randomUUID(),
      kind: "file",
      reason: reasonText(params.reason),
    },
  };
};

export { pendingReportApproval, type PendingReportApproval };
