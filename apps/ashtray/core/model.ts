const kinds = ["removal", "modification", "addition"] as const;
type Kind = typeof kinds[number];
type RecordKind = "draft" | "observation";
type Pair = readonly [string, string];
interface Connection<Id = bigint> {
  readonly id: Id;
  readonly pair: Pair;
  readonly description: string;
}
interface Change<Id = bigint> {
  readonly id: Id;
  readonly pair: Pair;
  readonly kind: Kind;
  readonly layer: string;
  readonly text: string;
  readonly references: string;
}
type Entry = Change | Connection;
interface Matrix {
  readonly type: RecordKind;
  readonly systems: readonly string[];
  readonly layers: readonly string[];
  readonly entries: readonly Entry[];
  readonly next: bigint;
}
const maximumId = 18_446_744_073_709_551_615n;
const namePattern = "^[a-z0-9][a-z0-9_-]{0,63}$";
const nameRegex = new RegExp(namePattern, "u");
const isName = (value: unknown): value is string => typeof value === "string" && nameRegex.test(value);
const isKind = (value: unknown): value is Kind => kinds.some(kind => kind === value);
const lineControl = /[\p{Cc}\u2028\u2029]/u;
const validText = (text: unknown): text is string => typeof text === "string" && text.isWellFormed() &&
  /[^\p{White_Space}]/u.test(text) && !lineControl.test(text);
const validReferences = (value: unknown): value is string => typeof value === "string" && value.isWellFormed() &&
  !lineControl.test(value.replaceAll("\n", ""));

const checkName = (value: string): string => {
  if (!isName(value)) {
    throw new Error(`invalid name ${JSON.stringify(value)}: use 1 to 64 lowercase ASCII letters, digits, hyphens, or underscores, starting with a letter or digit`);
  }
  return value;
};
const requireName = (names: readonly string[], axis: string, name: string): string => {
  if (!names.includes(name)) {
    throw new Error(`unknown ${axis} ${JSON.stringify(name)}`);
  }
  return name;
};
const systemPair = (systems: readonly string[], first: string, second: string): Pair => {
  requireName(systems, "system", first);
  requireName(systems, "system", second);
  if (first <= second) { return [first, second]; }
  return [second, first];
};
const entryLabel = (type: RecordKind): string => {
  if (type === "draft") { return "change"; }
  return "connection";
};
const emptyMatrix = (type: RecordKind): Matrix => {
  const layers: string[] = [];
  if (type === "draft") { layers.push("main"); }
  return { entries: [], layers, next: 1n, systems: [], type };
};
const validateText = (label: string, text: string): void => {
  if (!/[^\p{White_Space}]/u.test(text)) { throw new Error(`${label} text is empty`); }
  if (!validText(text)) { throw new Error(`${label} text must fit on one line and contain no control characters`); }
};
const checkReferences = (value: string): string => {
  if (!validReferences(value)) {
    throw new Error("change references must use line feeds for line breaks and contain no other control characters");
  }
  return value;
};
const validateEntry = (matrix: Matrix, entry: Entry): void => {
  const [first, second] = entry.pair;
  systemPair(matrix.systems, first, second);
  if (first > second) { throw new Error(`unordered pair in ${entryLabel(matrix.type)} c${entry.id}`); }
  if ("kind" in entry) {
    requireName(matrix.layers, "layer", entry.layer);
    validateText("change", entry.text);
    checkReferences(entry.references);
  } else { validateText("connection", entry.description); }
};
const checkMatrix = (matrix: Matrix): void => {
  for (const system of matrix.systems) { checkName(system); }
  if (matrix.next <= 0n || matrix.next > maximumId) { throw new Error(`invalid next ${entryLabel(matrix.type)} ID`); }
};
const validate = (matrix: Matrix): Matrix => {
  checkMatrix(matrix);
  const label = entryLabel(matrix.type);
  const ids = new Set<bigint>();
  for (const entry of matrix.entries) {
    if (entry.id <= 0n || entry.id >= matrix.next || ids.has(entry.id)) {
      throw new Error(`invalid or duplicate ${label} ID c${entry.id}`);
    }
    ids.add(entry.id);
    validateEntry(matrix, entry);
  }
  return matrix;
};

export {
  type Change, type Connection, type Entry, type Kind, type Matrix, type Pair, type RecordKind,
  checkName, checkReferences, emptyMatrix, entryLabel, isKind, isName, kinds, lineControl, maximumId, namePattern,
  requireName, systemPair, validReferences, validText, validate, validateText,
};
