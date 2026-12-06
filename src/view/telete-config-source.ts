export type Field = {
  name: string;
  kind?: "number" | "choice" | "json";
  choices?: readonly string[];
  placeholder?: string;
  help?: string;
};

export type Group = {
  name: string;
  fields: readonly Field[];
  groups?: readonly Group[];
  required?: boolean;
};

type Value = string | Fields;
export type Fields = Map<string, Value>;

export const toggles = ["true", "false"] as const;
export const projectFields: readonly Field[] = [
  { name: "repo", placeholder: "." },
  { name: "state", placeholder: ".git/telete-state" },
  { name: "queue", kind: "choice", choices: ["global", "repository"], placeholder: "Default (global)" },
  { name: "amend_fix", kind: "choice", choices: toggles, placeholder: "Default (false)" },
  { name: "amend_repair", kind: "choice", choices: toggles, placeholder: "Default (false)" },
  { name: "max_auto_repairs", kind: "number", placeholder: "1" },
  { name: "wake_interval_seconds", kind: "number", placeholder: "180" },
  { name: "parameters", kind: "json", placeholder: "{}", help: "Enter a JSON object." },
];

const commandFields: readonly Field[] = [
  { name: "program" },
  { name: "timeout_seconds", kind: "number", placeholder: "No limit" },
  { name: "args", kind: "json", placeholder: "[]", help: "Enter a JSON array of strings." },
  { name: "env", kind: "json", placeholder: "{}", help: "Enter a JSON object with string values." },
];

function command(name: string, required = false): Group {
  return { name, fields: commandFields, required };
}

const wakeCommand: Group = {
  name: "wake",
  fields: [
    { name: "program", help: "Enter an absolute executable path." },
    { name: "timeout_seconds", kind: "number", placeholder: "30" },
    ...commandFields.slice(2),
  ],
};

const commandGroups = [
  command("check", true), command("analyze"), command("fix"), command("repair"),
  command("prepare"), command("deploy"), wakeCommand,
];

export const workflowGroups: readonly Group[] = [
  ...commandGroups,
  {
    name: "integration",
    fields: [
      { name: "mode", kind: "choice", choices: ["automatic", "manual", "off"], placeholder: "Default (automatic)" },
      { name: "branch", placeholder: "main" },
    ],
  },
  {
    name: "batch",
    fields: [
      { name: "target" }, { name: "base" },
      { name: "max_auto_repairs", kind: "number", placeholder: "1" },
    ],
    groups: [command("compose", true), command("merge_repair"), command("check"), command("repair")],
  },
];

export function parseJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

function isJsonObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isConfigObject(source: string): boolean {
  return isJsonObject(parseJson(source));
}

const jsonToken = /"(?:\\.|[^"\\])*"|[{}[\],:]|[^{}[\],:"\s]+/gu;

function endOfValue(tokens: RegExpStringIterator<RegExpMatchArray>, first: RegExpMatchArray) {
  let last = first;
  let depth = first[0] === "{" || first[0] === "[" ? 1 : 0;
  while (depth > 0) {
    const token = tokens.next().value;
    if (!token) break;
    last = token;
    if (token[0] === "{" || token[0] === "[") depth += 1;
    if (token[0] === "}" || token[0] === "]") depth -= 1;
  }
  return (last.index ?? 0) + last[0].length;
}

// Use JSON.parse for structure and retain each value's original JSON text.
function readFields(source: string, groups: readonly Group[]): Fields | null {
  if (!isConfigObject(source)) return null;
  const fields: Fields = new Map();
  const tokens = source.matchAll(jsonToken);
  tokens.next();
  for (const key of tokens) {
    if (key[0] === "}") break;
    const name = parseJson(key[0]);
    if (typeof name !== "string" || fields.has(name)) return null;
    tokens.next();
    const first = tokens.next().value;
    if (!first) return null;
    const raw = source.slice(first.index, endOfValue(tokens, first));
    const group = groups.find(item => item.name === name);
    const nested = group ? readFields(raw, group.groups ?? []) : null;
    if (nested === null && group && isConfigObject(raw)) return null;
    fields.set(name, nested ?? raw);
    tokens.next();
  }
  return fields;
}

export function readTeleteFields(source: string) {
  return readFields(source, workflowGroups);
}

function indentValue(raw: string) {
  const indent = /\n(?<spaces>[ \t]*)[}\]]$/u.exec(raw)?.groups?.spaces ?? "";
  return raw.replaceAll(/\n(?<spaces>[ \t]*)/gu, (_newline: string, spacing: string) =>
    `\n  ${spacing.startsWith(indent) ? spacing.slice(indent.length) : spacing}`);
}

function writeFields(fields: Fields): string {
  if (fields.size === 0) return "{}";
  const lines = [...fields].map(([name, value]) => {
    const raw = typeof value === "string" ? value : writeFields(value);
    return `  ${JSON.stringify(name)}: ${indentValue(raw)}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

export function writeTeleteFields(fields: Fields) {
  return `${writeFields(fields)}\n`;
}

export function setField(fields: Fields, name: string, value: Value | undefined) {
  const next: Fields = new Map(fields);
  if (value === undefined) next.delete(name);
  else next.set(name, value);
  return next;
}
