import { isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import { object } from "./codex-items";
import { defaultLimit, kinds, searchProfile } from "./query";

const serverName = "principia";
const minimumLimit = 1;
const maximumLimit = 100;
const protocolVersion = "2025-11-25";
const tool = {
  name: "search",
  description: "Find saved chats, Ashtray drafts, and agent activity in the active Principia profile. Matches a literal phrase without regard to case and returns excerpts, newest first.",
  inputSchema: {
    type: "object",
    properties: {
      phrase: { type: "string", minLength: 1 },
      type: { type: "string", enum: kinds },
      limit: { type: "integer", minimum: minimumLimit, maximum: maximumLimit, default: defaultLimit },
    },
    required: ["phrase"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

type RequestId = string | number;

const textContent = (text: string) => [{ type: "text", text }];
const toolError = (message: string) => ({ isError: true, content: textContent(message) });

const search = async (profile: string, input: unknown) => {
  const args = object(input);
  const { phrase, type, limit = defaultLimit } = args;
  if (Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) {
    return toolError("Use only the phrase, type, and limit arguments.");
  }
  if (typeof phrase !== "string" || !phrase.trim()) {
    return toolError("Enter a nonempty search phrase.");
  }
  const kind = kinds.find(value => value === type);
  if (type !== undefined && !kind) {
    return toolError("Type must be chat, draft, or activity.");
  }
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < minimumLimit || limit > maximumLimit) {
    return toolError(`Limit must be an integer from ${minimumLimit} to ${maximumLimit}.`);
  }
  try {
    const structuredContent = { results: await searchProfile(profile, phrase, kind, limit) };
    return { structuredContent, content: textContent(JSON.stringify(structuredContent)) };
  } catch (error) {
    return toolError(`Could not search Principia: ${error instanceof Error ? error.message : String(error)}`);
  }
};

const reply = (id: RequestId | null, body: Readonly<Record<string, unknown>>): Promise<void> =>
  new Promise((resolve, reject) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...body })}\n`, error => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });

const rpcError = (id: RequestId | null, code: number, message: string): Promise<void> =>
  reply(id, { error: { code, message } });

const receive = async (profile: string, line: string): Promise<void> => {
  let value: unknown;
  try {
    value = JSON.parse(line) as unknown;
  } catch {
    return rpcError(null, -32700, "Parse error");
  }
  const { id, jsonrpc, method, params } = object(value);
  const requestId = typeof id === "string" || typeof id === "number" ? id : null;
  if (jsonrpc !== "2.0" || typeof method !== "string" || (id !== undefined && requestId === null)) {
    return rpcError(requestId, -32600, "Invalid request");
  }
  if (requestId === null) {
    return;
  }
  switch (method) {
    case "initialize": {
      const requestedVersion = object(params).protocolVersion;
      return reply(requestId, {
        result: {
          protocolVersion: requestedVersion === "2025-06-18" ? requestedVersion : protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: serverName, version: "1.0.0" },
        },
      });
    }
    case "ping":
      return reply(requestId, { result: {} });
    case "tools/list":
      return reply(requestId, { result: { tools: [tool] } });
    case "tools/call": {
      const call = object(params);
      if (call.name !== tool.name) {
        return rpcError(requestId, -32602, "Unknown tool");
      }
      return reply(requestId, { result: await search(profile, call.arguments) });
    }
    default:
      return rpcError(requestId, -32601, "Method not found");
  }
};

const [profile, ...extra] = Bun.argv.slice(2);
if (!profile || !isAbsolute(profile) || extra.length > 0) {
  throw new Error("Pass the absolute Principia profile directory as the only argument.");
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
for await (const line of lines) {
  await receive(profile, line);
}
