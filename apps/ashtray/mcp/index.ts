#!/usr/bin/env bun
import { call, definition, isObject, stringify, toolName, tools } from "./tools";
import { defaultStore, storeArguments, storeUsage } from "../io/locations";
import type { Store } from "../core/execute";
import { createInterface } from "node:readline";
import pathTools from "node:path";
import { version } from "../core/commands";

const managedRoot = (): string => {
  const { PRINCIPIA_ASHTRAY_ROOT: base, PRINCIPIA_ASHTRAY_SCOPE: scope } = Bun.env;
  if (typeof base !== "string" || !pathTools.isAbsolute(base) || pathTools.basename(base) !== "ashtray") {
    throw new Error("Principia must supply the absolute path to the profile's ashtray directory.");
  }
  if (typeof scope !== "string" || !/^(?:workspace|[a-f0-9]{64})$/u.test(scope)) {
    throw new Error("Principia must select a project hash or workspace for Ashtray.");
  }
  return pathTools.join(base, scope);
};
const managedStore = (): Store => {
  const root = managedRoot();
  const access = Bun.env.PRINCIPIA_ASHTRAY_ACCESS;
  if (access === "write") { return { access: "managed", root }; }
  if (access === "read") { return { access: "read-only", root }; }
  throw new Error("Principia must specify read or write access to Ashtray.");
};
const standaloneStore = (args: readonly string[], access: "read-only" | "standalone"): Store => {
  const options = storeArguments(args);
  if (options === false) { throw new Error(storeUsage); }
  const { args: rest, root = defaultStore() } = options;
  if (rest.length === 0) { return { access, root }; }
  if (access === "standalone" && rest.length === 1 && rest[0] === "--read-only") {
    return { access: "read-only", root };
  }
  throw new Error("Use [--store PATH] [--read-only] or --managed.");
};
const serverStore = (args: readonly string[]): Store => {
  if (args.includes("--managed")) {
    if (args.length !== 1) { throw new Error("Use --managed alone."); }
    return managedStore();
  }
  if (args[0] === "--read-only") { return standaloneStore(args.slice(1), "read-only"); }
  return standaloneStore(args, "standalone");
};
const argumentOffset = 2;
const store = serverStore(Bun.argv.slice(argumentOffset));
const available = tools(store.access);
const invalidParams = -32_602;
const invalidRequest = -32_600;
const unknownMethod = -32_601;
const parseFailure = -32_700;
const rpcError = (code: number, message: string): object => ({ error: { code, message } });
const initialize = (requested: unknown): object => {
  let protocolVersion = "2025-11-25";
  if (requested === "2025-06-18") { protocolVersion = requested; }
  return { result: { capabilities: { tools: {} }, protocolVersion, serverInfo: { name: "ashtray", version } } };
};
const callTool = async (input: unknown): Promise<object> => {
  if (!isObject(input)) { return rpcError(invalidParams, "Invalid tool call"); }
  const spec = available.find(command => toolName(command) === input.name);
  if (!spec) { return rpcError(invalidParams, "Unknown tool"); }
  return { result: await call(spec, input.arguments, store) };
};
const dispatch = async (method: string, input: unknown): Promise<object> => {
  if (method === "ping") { return { result: {} }; }
  if (method === "tools/list") { return { result: { tools: available.map(spec => definition(spec)) } }; }
  if (method === "initialize") { return initialize(isObject(input) && input.protocolVersion); }
  if (method !== "tools/call") { return rpcError(unknownMethod, "Method not found"); }
  return callTool(input);
};
const output = Bun.stdout.writer();
const reply = async (id: string | number | null, body: Readonly<object>): Promise<void> => {
  await output.write(`${stringify({ id, jsonrpc: "2.0", ...body })}\n`);
  await output.flush();
};
// oxlint-disable-next-line unicorn/no-null -- JSON-RPC errors use null when the request has no valid ID.
const unknownId = null;
const parseFailureSentinel = Symbol("parse failure");
const parse = (line: string): unknown => {
  try { return JSON.parse(line); }
  catch { return parseFailureSentinel; }
};
const receive = async (line: string): Promise<void> => {
  const request = parse(line);
  if (request === parseFailureSentinel) { return reply(unknownId, rpcError(parseFailure, "Parse error")); }
  if (!isObject(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return reply(unknownId, rpcError(invalidRequest, "Invalid request"));
  }
  if (!Object.hasOwn(request, "id")) { return; }
  if (typeof request.id !== "string" && typeof request.id !== "number") {
    return reply(unknownId, rpcError(invalidRequest, "Invalid request"));
  }
  await reply(request.id, await dispatch(request.method, request.params));
};
const lines = createInterface({ crlfDelay: Infinity, input: process.stdin, terminal: false });
for await (const line of lines) {
  await receive(line);
}
