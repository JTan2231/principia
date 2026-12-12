#!/usr/bin/env bun
import { call, definition, isObject, stringify, toolName, tools } from "./tools";
import type { Access } from "../core/execute";
import { createInterface } from "node:readline";
import { version } from "../core/commands";

const accessMode = (args: readonly string[]): Access => {
  if (args.length === 0) { return "standalone"; }
  if (args.length === 1 && args[0] === "--read-only") { return "read-only"; }
  if (args.length === 1 && args[0] === "--managed") {
    if (Bun.env.PRINCIPIA_ASHTRAY_ACCESS === "write") { return "managed"; }
    return "read-only";
  }
  throw new Error("Use --read-only or --managed, or omit both options.");
};
const argumentOffset = 2;
const access = accessMode(Bun.argv.slice(argumentOffset));
const available = tools(access);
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
  return { result: await call(spec, input.arguments, access) };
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
