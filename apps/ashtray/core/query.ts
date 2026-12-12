import type { Entry, Matrix, Pair } from "./model";
import { kinds, requireName } from "./model";
import type { Input } from "./commands";
import { selectedPair } from "./edit";

interface Selection {
  readonly name: string;
  readonly matrix: Matrix;
  readonly pair?: Pair;
  readonly layer?: string;
}
const compareText = (left: string, right: string): number => {
  if (left === right) { return 0; }
  if (left < right) { return -1; }
  return 1;
};
const byId = (left: Entry, right: Entry): number => {
  if (left.id === right.id) { return 0; }
  if (left.id < right.id) { return -1; }
  return 1;
};
const byKind = (left: Entry, right: Entry): number => {
  if ("kind" in left && "kind" in right) { return kinds.indexOf(left.kind) - kinds.indexOf(right.kind); }
  return 0;
};
const overviewOrder = (left: Entry, right: Entry): number =>
  compareText(left.pair[0], right.pair[0]) || compareText(left.pair[1], right.pair[1]) ||
  byKind(left, right) || byId(left, right);

const select = (name: string, matrix: Matrix, { layer, ...args }: Input): Selection => {
  if (typeof layer === "string") { requireName(matrix.layers, "layer", layer); }
  let entries = matrix.entries.filter(row => typeof layer !== "string" || ("layer" in row && row.layer === layer));
  if (typeof args.system_a === "string") {
    const pair = selectedPair(matrix, args);
    entries = entries.filter(row => row.pair[0] === pair[0] && row.pair[1] === pair[1]);
    if (matrix.type === "draft") { entries = entries.toSorted(overviewOrder); }
    return { layer, matrix: { ...matrix, entries }, name, pair };
  }
  return { layer, matrix: { ...matrix, entries: entries.toSorted(overviewOrder) }, name };
};
export { type Selection, compareText, overviewOrder, select };
