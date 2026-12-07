import { open, realpath } from "node:fs/promises";
import type { PermissionMode } from "#src/shared/rpc";
// oxlint-disable-next-line import/no-nodejs-modules -- Read the local rollout as a line stream in the desktop process.
import { createInterface } from "node:readline";
import { isObject } from "./rpc-requests";
import nodePath from "node:path";
import { optional } from "./protocol-fields";

const maxRolloutBytes = 134_217_728;
const lastByte = 1;

const sandboxAccess = (policy: unknown, sandbox: unknown): PermissionMode | undefined => {
  if (!isObject(sandbox)) {
    return optional();
  }
  if (policy === "never" && sandbox.type === "read-only") {
    return "read-only";
  }
  if (policy === "on-request" && sandbox.type === "workspace-write") {
    return "ask";
  }
  if (policy === "never" && sandbox.type === "danger-full-access") {
    return "full-access";
  }
  return optional();
};

const contextAccess = (line: string, turnId: string): PermissionMode | undefined => {
  if (!line.includes('"turn_context"') || !line.includes(turnId)) {
    return optional();
  }
  const event: unknown = JSON.parse(line);
  if (isObject(event) && event.type === "turn_context" && isObject(event.payload) && event.payload.turn_id === turnId) {
    return sandboxAccess(event.payload.approval_policy, event.payload.sandbox_policy);
  }
  return optional();
};

type Lines = AsyncIterable<string> & Readonly<Pick<ReturnType<typeof createInterface>, "close">>;

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Iteration consumes the local line stream.
const findAccess = async (lines: Lines, turnId: string): Promise<PermissionMode | undefined> => {
  for await (const line of lines) {
    const mode = contextAccess(line, turnId);
    if (mode) {
      return mode;
    }
  }
  return optional();
};

type RolloutStream = ReturnType<Awaited<ReturnType<typeof open>>["createReadStream"]>;

const scanAccess = async (
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The line reader consumes and closes the stream.
  input: RolloutStream, turnId: string,
): Promise<PermissionMode | undefined> => {
  const lines = createInterface({ crlfDelay: Infinity, input });
  try {
    return await findAccess(lines, turnId);
  } finally {
    lines.close();
    input.destroy();
  }
};

const readAccess = async (path: string, turnId: string): Promise<PermissionMode | undefined> => {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (info.isFile() && info.size > 0) {
      const input = file.createReadStream({ autoClose: false, end: Math.min(info.size, maxRolloutBytes) - lastByte });
      return await scanAccess(input, turnId);
    }
  } finally {
    await file.close();
  }
  return optional();
};

const draftInvocationAccess = async (
  codexHome: string, { path, id }: Readonly<{ path: string | null; id: string }>, turnId: string,
): Promise<PermissionMode | undefined> => {
  if (typeof path !== "string" || !nodePath.basename(path).endsWith(`-${id}.jsonl`)) {
    return optional();
  }
  try {
    const [file, home] = await Promise.all([realpath(path), realpath(codexHome)]);
    const [folder] = nodePath.relative(home, file).split(nodePath.sep);
    if (folder === "sessions" || folder === "archived_sessions") {
      return await readAccess(file, turnId);
    }
  } catch {
    // Older drafts can lack retained invocation details.
  }
  return optional();
};

export { draftInvocationAccess };
