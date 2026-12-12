import type { Entry, Matrix, Pair } from "./model";
import type { Input, Request } from "./commands";
import { checkName, checkReferences, entryLabel, isKind, maximumId, requireName, systemPair, validateText } from "./model";
import { required } from "./commands";

const lookup = (matrix: Matrix, args: Input): Entry => {
  const id = required(args, "id");
  const label = entryLabel(matrix.type);
  if (!/^c[1-9]\d*$/u.test(id) || id.length > maximumId.toString().length + 1 || BigInt(id.slice(1)) > maximumId) {
    throw new Error(`invalid ${label} ID ${JSON.stringify(id)}, expected an ID such as c1`);
  }
  const entry = matrix.entries.find(row => `c${row.id}` === id);
  if (!entry) { throw new Error(`unknown ${label} ${id}`); }
  return entry;
};
const selectedPair = (matrix: Matrix, args: Input): Pair =>
  systemPair(matrix.systems, required(args, "system_a"), required(args, "system_b"));

const changeLayer = (layers: readonly string[], layer?: string): string => {
  if (typeof layer === "string") { return requireName(layers, "layer", layer); }
  if (layers.length !== 1) { throw new Error("specify --layer when the draft has several layers"); }
  return layers[0];
};
const entryText = (matrix: Matrix, args: Input): string => {
  if (matrix.type === "observation") { return required(args, "description"); }
  return required(args, "objective");
};
const createEntry = (matrix: Matrix, args: Input): Entry => {
  const id = matrix.next;
  const pair = selectedPair(matrix, args);
  const text = entryText(matrix, args);
  validateText(entryLabel(matrix.type), text);
  if (matrix.type === "observation") { return { description: text, id, pair }; }
  if (!isKind(args.kind)) { throw new Error("invalid change kind"); }
  const references = checkReferences(args.references ?? "");
  return { id, kind: args.kind, layer: changeLayer(matrix.layers, args.layer), pair, references, text };
};
const revise = (matrix: Matrix, entry: Entry, args: Input): Entry => {
  let { pair } = entry;
  if (typeof args.system_a === "string") { pair = selectedPair(matrix, args); }
  if ("description" in entry) { return { ...entry, description: args.description ?? entry.description, pair }; }
  return {
    ...entry, ...(isKind(args.kind) && { kind: args.kind }), layer: args.layer ?? entry.layer, pair,
    references: args.references ?? entry.references, text: args.objective ?? entry.text,
  };
};
const editEntry = (matrix: Matrix, { command, args }: Request): Matrix => {
  if (command.path.endsWith(" add")) {
    const added = createEntry(matrix, args);
    if (matrix.next === maximumId) { throw new Error(`${entryLabel(matrix.type)} IDs exhausted`); }
    return { ...matrix, entries: [...matrix.entries, added], next: matrix.next + 1n };
  }
  const current = lookup(matrix, args);
  if (command.path.endsWith(" delete")) {
    return { ...matrix, entries: matrix.entries.filter(entry => entry !== current) };
  }
  const entries = matrix.entries.with(matrix.entries.indexOf(current), revise(matrix, current, args));
  return { ...matrix, entries };
};
const checkDeletion = (matrix: Matrix, axis: string, name: string): void => {
  if (axis === "layer" && matrix.layers.length === 1) { throw new Error("keep at least one layer in the draft"); }
  const used = matrix.entries.find(entry => {
    if (axis === "layer") { return "layer" in entry && entry.layer === name; }
    return entry.pair.includes(name);
  });
  if (used) {
    throw new Error(`${axis} "${name}" is used by c${used.id}; move or delete its ${entryLabel(matrix.type)}s first`);
  }
};
const renamed = (entry: Entry, axis: string, args: Input): Entry => {
  const next = required(args, "new");
  const replace = (name: string): string => {
    if (name === args.old) { return next; }
    return name;
  };
  if (axis === "layer" && "layer" in entry) { return { ...entry, layer: replace(entry.layer) }; }
  const [first, second] = entry.pair.map(name => replace(name)).toSorted();
  return { ...entry, pair: [first, second] };
};
const axisNames = (matrix: Matrix, axis: string): readonly string[] => {
  if (axis === "layer") { return matrix.layers; }
  return matrix.systems;
};
const addName = (names: readonly string[], axis: string, value: string): string[] => {
  const next = checkName(value);
  if (names.includes(next)) { throw new Error(`${axis} "${next}" already exists`); }
  return [...names, next].toSorted();
};
const editAxis = (matrix: Matrix, axis: string, { command, args }: Request): Matrix => {
  const names = axisNames(matrix, axis);
  const key = `${axis}s`;
  if (command.path.endsWith(" add")) { return { ...matrix, [key]: addName(names, axis, required(args, "name")) }; }
  const old = requireName(names, axis, args.old ?? required(args, "name"));
  if (command.path.endsWith(" delete")) {
    checkDeletion(matrix, axis, old);
    return { ...matrix, [key]: names.filter(name => name !== old) };
  }
  return {
    ...matrix,
    entries: matrix.entries.map(entry => renamed(entry, axis, args)),
    [key]: addName(names, axis, required(args, "new")).filter(name => name !== old),
  };
};
const groupIndex = -2;
const edit = (matrix: Matrix, request: Request): Matrix => {
  const axis = request.command.path.split(" ").at(groupIndex);
  if (axis === "layer" || axis === "system") { return editAxis(matrix, axis, request); }
  return editEntry(matrix, request);
};
export { axisNames, edit, selectedPair };
