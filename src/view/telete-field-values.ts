import type { Fields, Group, Value } from "./telete-config-source";
import { isDefined } from "#src/shared/optional";
import { workflowGroups } from "./telete-config-source";

const jsonString = (raw: string): string => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") {
      return parsed;
    }
  } catch {
    // Preserve an incomplete value while the user edits it.
  }
  return raw;
};

const isConfigObject = (source: string): boolean => {
  try {
    const value: unknown = JSON.parse(source);
    return value instanceof Object && !Array.isArray(value);
  } catch {
    return false;
  }
};

const jsonToken = /"(?:\\.|[^"\\])*"|[{}[\],:]|[^{}[\],:"\s]+/gu;
const openToken = 1;
const closeToken = -1;
const tokenDepth = (token: string): number => {
  if (token === "{" || token === "[") { return openToken; }
  if (token === "}" || token === "]") { return closeToken; }
  return 0;
};

type Tokens = RegExpStringIterator<RegExpMatchArray>;
type Token = Readonly<Pick<RegExpMatchArray, 0 | "index">>;

// The original text retains number precision and unknown config values.
const endOfValue = (tokens: Readonly<Pick<Tokens, "next">>, first: Token): number => {
  let last = first;
  let depth = tokenDepth(first[0]);
  while (depth > 0) {
    const token = tokens.next().value;
    if (!token) { throw new SyntaxError("Incomplete configuration value."); }
    last = token;
    depth += tokenDepth(token[0]);
  }
  return (last.index ?? 0) + last[0].length;
};

const fieldName = (key: string, fields: Fields): string => {
  const name = jsonString(key);
  if (fields.has(name)) { throw new SyntaxError("Duplicate configuration field."); }
  return name;
};

const readFields = (source: string, groups: readonly Group[]): Fields => {
  const fields = new Map<string, Value>();
  const tokens = source.matchAll(jsonToken);
  tokens.next();
  const readValue = (group?: Group): Value => {
    tokens.next();
    const first = tokens.next().value;
    if (!first) { throw new SyntaxError("Missing configuration value."); }
    const raw = source.slice(first.index, endOfValue(tokens, first));
    tokens.next();
    if (group && isConfigObject(raw)) { return readFields(raw, group.groups ?? []); }
    return raw;
  };
  for (const key of tokens) {
    if (key[0] === "}") { break; }
    const name = fieldName(key[0], fields);
    fields.set(name, readValue(groups.find(group => group.name === name)));
  }
  return fields;
};

const readTeleteFields = (source: string): Fields | false => {
  if (!isConfigObject(source)) { return false; }
  try {
    return readFields(source, workflowGroups);
  } catch {
    return false;
  }
};

const indentValue = (raw: string): string => {
  const indent = /\n(?<spaces>[ \t]*)[}\]]$/u.exec(raw)?.groups?.spaces ?? "";
  return raw.replaceAll(/\n(?<spaces>[ \t]*)/gu, (_newline: string, spacing: string) => {
    if (spacing.startsWith(indent)) { return `\n  ${spacing.slice(indent.length)}`; }
    return `\n  ${spacing}`;
  });
};

const writeFields = (fields: Fields): string => {
  if (fields.size === 0) { return "{}"; }
  const lines = [...fields].map(([name, value]: readonly [string, Value]) => {
    let raw = value;
    if (typeof raw !== "string") { raw = writeFields(raw); }
    return `  ${JSON.stringify(name)}: ${indentValue(raw)}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
};

const writeTeleteFields = (fields: Fields): string => `${writeFields(fields)}\n`;

const setField = (fields: Fields, name: string, value?: Value): Fields => {
  const next = new Map(fields);
  if (isDefined(value)) { next.set(name, value); }
  else { next.delete(name); }
  return next;
};

export { isConfigObject, jsonString, readTeleteFields, setField, writeTeleteFields };
