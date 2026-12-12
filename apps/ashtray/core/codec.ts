import type { Entry, Matrix, Pair, RecordKind } from "./model";
import { checkName, checkReferences, isKind, maximumId, requireName } from "./model";

type Fields = Readonly<Record<string, unknown>>;
const integer = /^(?:0|[1-9]\d*)$/u;
const indent = 2;

// JSON.parse rounds large counters and accepts duplicate keys.
// Capture integers in field order and check each object before decoding.
class Tokens {
  private readonly numbers: bigint[] = [];
  private readonly objects: Set<string>[] = [];
  private index = 0;

  private key(token: string): void {
    const key: unknown = JSON.parse(token.slice(0, -1));
    const keys = this.objects.at(-1);
    if (typeof key !== "string" || !keys) { throw new Error("invalid field name"); }
    if (keys.has(key)) { throw new Error(`duplicate field \`${key}\``); }
    keys.add(key);
  }
  private number(token: string): string {
    if (!integer.test(token) || token.length > maximumId.toString().length || BigInt(token) > maximumId) {
      throw new Error("expected an unsigned 64-bit integer");
    }
    this.numbers.push(BigInt(token));
    return "0";
  }
  private token(token: string): string {
    if (token === "{") { this.objects.push(new Set()); }
    else if (token === "}") { this.objects.pop(); }
    else if (token.endsWith(":")) { this.key(token); }
    else if (!token.startsWith('"')) { return this.number(token); }
    return token;
  }
  public parse(source: string): unknown {
    const tokens = /"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/gu;
    const normalized = source.replaceAll(tokens, token => this.token(token));
    return JSON.parse(normalized, (_key, value: unknown): unknown => {
      if (typeof value !== "number") { return value; }
      const number = this.numbers[this.index];
      this.index += 1;
      return number;
    });
  }
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const fields = (value: unknown, allowed: readonly string[]): Fields => {
  if (!isFields(value)) { throw new Error("expected a JSON object"); }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) { throw new Error(`unknown field \`${key}\``); }
  }
  for (const key of allowed) {
    if (!["layers", "layer", "references"].includes(key) && !Object.hasOwn(value, key)) {
      throw new Error(`missing field \`${key}\``);
    }
  }
  return value;
};
const stringValue = (value: unknown): string => {
  if (typeof value !== "string" || !value.isWellFormed()) { throw new Error("expected a Unicode string"); }
  return value;
};
const idValue = (value: unknown): bigint => {
  if (typeof value !== "bigint") { throw new TypeError("expected an unsigned 64-bit integer"); }
  return value;
};
const array = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) { throw new TypeError("expected an array"); }
  return value;
};
const checkLayer = (name: string, duplicate: boolean): void => {
  checkName(name);
  if (duplicate) { throw new Error(`layer "${name}" already exists`); }
};
const names = (value: unknown, layers = false): string[] => {
  const result = new Set<string>();
  for (const element of array(value)) {
    const name = stringValue(element);
    if (layers) { checkLayer(name, result.has(name)); }
    result.add(name);
  }
  if (layers && result.size === 0) { throw new Error("a draft needs at least one layer"); }
  return [...result].toSorted();
};
const pairSize = 2;
const pairValue = (value: unknown): Pair => {
  const pair = array(value);
  if (pair.length !== pairSize) { throw new Error("expected two systems"); }
  return [stringValue(pair[0]), stringValue(pair[1])];
};
const change = (value: unknown, layers: readonly string[], legacy: boolean): Entry => {
  const row = fields(value, ["id", "pair", "kind", "layer", "text", "references"]);
  const id = idValue(row.id);
  const { layer = "main", references = "" } = row;
  if (!isKind(row.kind)) { throw new Error("expected removal, modification, or addition"); }
  if (legacy && Object.hasOwn(row, "layer")) { throw new Error(`change c${id} has a layer but the draft has no layers field`); }
  if (!legacy && !Object.hasOwn(row, "layer")) { throw new Error(`missing layer for change c${id}`); }
  return {
    id, kind: row.kind, layer: requireName(layers, "layer", stringValue(layer)), pair: pairValue(row.pair),
    references: checkReferences(stringValue(references)), text: stringValue(row.text),
  };
};
const connection = (value: unknown): Entry => {
  const row = fields(value, ["id", "pair", "description"]);
  return { description: stringValue(row.description), id: idValue(row.id), pair: pairValue(row.pair) };
};
const parseDocument = (type: RecordKind, source: string): Matrix => {
  const value = new Tokens().parse(source);
  if (type === "draft") {
    const row = fields(value, ["systems", "layers", "changes", "next_change_id"]);
    const legacy = !Object.hasOwn(row, "layers");
    let layers = ["main"];
    if (!legacy) { layers = names(row.layers, true); }
    return {
      entries: array(row.changes).map(entry => change(entry, layers, legacy)), layers,
      next: idValue(row.next_change_id), systems: names(row.systems), type,
    };
  }
  const row = fields(value, ["systems", "connections", "next_connection_id"]);
  return {
    entries: array(row.connections).map(item => connection(item)), layers: [], next: idValue(row.next_connection_id),
    systems: names(row.systems), type,
  };
};

const order = ["systems", "layers", "changes", "next_change_id", "connections", "next_connection_id",
  "id", "pair", "kind", "layer", "text", "references", "description"];
const savedEntry = (entry: Entry): object => {
  const id = entry.id.toString();
  if ("description" in entry) { return { ...entry, id }; }
  const { references, ...changeFields } = entry;
  return { ...changeFields, id, ...(references && { references }) };
};
const encode = ({ type, systems, layers, entries, next }: Matrix): string => {
  const rows = entries.map(entry => savedEntry(entry));
  const counter = next.toString();
  const value = {
    systems,
    ...(type === "draft" && { changes: rows, layers, next_change_id: counter }),
    ...(type === "observation" && { connections: rows, next_connection_id: counter }),
  };
  const json = JSON.stringify(value, order, indent);
  // Only unquote numeric fields at the start of a line. Text is JSON escaped.
  return `${json.replaceAll(/^(?<key> +"(?:id|next_change_id|next_connection_id)": )"(?<value>\d+)"/gmu, "$<key>$<value>")}\n`;
};
export { encode, parseDocument };
