import type { Access, Result, Store } from "../core/execute";
import type { Command, Request } from "../core/commands";
import { commands, readOnly } from "../core/commands";
import { kinds, namePattern } from "../core/model";
import { execute } from "../core/execute";
import { message } from "../io/store";

type Fields = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Fields => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const pairSize = 2;
const name = { pattern: namePattern, type: "string" };
const text = { type: "string" };
const schemas: Readonly<Partial<Record<string, object>>> = {
  description: text, edge: text,
  id: { pattern: "^c[1-9][0-9]*$", type: "string" },
  json: { description: "The complete saved document as a JSON string.", type: "string" },
  kind: { enum: kinds, type: "string" },
  objective: text,
  pair: { items: name, maxItems: pairSize, minItems: pairSize, type: "array" },
  references: text,
  regex: { default: false, type: "boolean" },
  title: text,
};
const toolName = (spec: Command): string => spec.path.replaceAll(" ", "_");
const definition = (spec: Command): object => {
  const required = [...spec.positional];
  if (spec.flags.includes("json")) { required.push("json"); }
  const keys = [...spec.positional, ...spec.flags];
  const properties = Object.fromEntries(keys.map(key => [key, schemas[key] ?? name]));
  return {
    annotations: { destructiveHint: !readOnly(spec), openWorldHint: false, readOnlyHint: readOnly(spec) },
    description: `Ashtray ${spec.path}. ${spec.summary}`,
    inputSchema: {
      additionalProperties: false, properties, required, type: "object",
      ...(spec.path.endsWith(" edit") && { anyOf: spec.flags.map(key => ({ required: [key] })) }),
    },
    name: toolName(spec),
  };
};
const tools = (access: Access): readonly Command[] => commands.filter(spec => access !== "read-only" || readOnly(spec));
const asPair = (value: unknown): readonly [string, string] => {
  if (!Array.isArray(value) || value.length !== pairSize || typeof value[0] !== "string" || typeof value[1] !== "string") {
    throw new Error("Supply a pair of two system names.");
  }
  return [value[0], value[1]];
};
const argument = (key: string, value: unknown): Record<string, string> => {
  if (key === "pair") {
    const [first, second] = asPair(value);
    return { system_a: first, system_b: second };
  }
  if (key === "regex" && typeof value === "boolean") { return { regex: String(value) }; }
  if (key !== "regex" && typeof value === "string" && value.isWellFormed()) { return { [key]: value }; }
  throw new Error(`Invalid value for ${key}.`);
};
const request = (command: Command, input: unknown = {}): Request => {
  if (!isObject(input)) { throw new Error("Supply a tool argument object."); }
  const args: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!command.positional.includes(key) && !command.flags.includes(key)) { throw new Error(`Unknown argument ${key}.`); }
    Object.assign(args, argument(key, value));
  }
  return { args, command };
};
const stringify = (responseValue: unknown): string => JSON.stringify(responseValue, (key, value: unknown) => {
  if (typeof value !== "bigint") { return value; }
  if (key === "id") { return `c${value}`; }
  return value.toString();
});
const response = (result: Result): object => {
  const incomplete = "failures" in result && result.failures.length > 0;
  return { content: [{ text: stringify(result), type: "text" }], isError: incomplete, structuredContent: result };
};
const call = async (command: Command, input: unknown, store: Store): Promise<object> => {
  try {
    return response(await execute(request(command, input), store));
  } catch (error) {
    return { content: [{ text: message(error), type: "text" }], isError: true, structuredContent: { error: message(error) } };
  }
};
export { call, definition, isObject, stringify, toolName, tools };
