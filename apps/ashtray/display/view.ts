import type { Entry, Kind, Matrix } from "../core/model";
import type { Hit, Results } from "../search/search";
import { maximum, wrap } from "./text";
import type { Result } from "../core/execute";
import type { Selection } from "../core/query";
import { kinds } from "../core/model";
import { table } from "./table";

const headings: Readonly<Record<Kind, string>> = { addition: "Additions", modification: "Modifications", removal: "Removals" };
const systems = ["System A", "System B"];
const changeHeaders = [...systems, "Kind", "Layer"];
const observationHeaders = [...systems, "ID", "Description"];
const overview = (entries: readonly Entry[], search: boolean): string => {
  const rows = entries.map(entry => {
    const id = `c${entry.id}`;
    if ("description" in entry) { return [...entry.pair, id, entry.description]; }
    const fields = [...entry.pair, entry.kind, entry.layer];
    if (!search) { return [...fields, entry.text, entry.references]; }
    let objective = entry.text;
    if (entry.references) { objective += `\nReferences\n${entry.references}`; }
    return [...fields, id, objective];
  });
  if ("description" in entries[0]) { return table([observationHeaders, ...rows]); }
  if (search) { return table([[...changeHeaders, "ID", "Objective"], ...rows]); }
  return table([[...changeHeaders, "Objective", "References"], ...rows], true);
};
const minimumRoom = 4;
const statement = (label: string, text: string): string => {
  const prefix = `  ${label}  `;
  if (prefix.length + minimumRoom > maximum) { return `${wrap(label, "  ")}\n${wrap(text, "    ")}`; }
  return wrap(text, prefix);
};
const detail = (row: Entry, layerWidth: number): string => {
  if ("description" in row) { return statement(`c${row.id}`, row.description); }
  const objective = statement(`${row.layer.padEnd(layerWidth)}  c${row.id}`, row.text);
  const references = (row.references || "(none)").split("\n").map(line => wrap(line, "      "));
  return [objective, "    References", ...references].join("\n");
};
const details = ({ type, entries }: Matrix): string => {
  let layerWidth = 0;
  for (const row of entries) {
    if ("layer" in row) { layerWidth = Math.max(layerWidth, row.layer.length); }
  }
  const group = (title: string, items: readonly Entry[]): string =>
    `\n${title}\n${items.map(entry => detail(entry, layerWidth)).join("\n") || "  (none)"}`;
  if (type === "observation") { return group("Connections", entries); }
  return kinds.map(kind => group(headings[kind], entries.filter(row => "kind" in row && row.kind === kind))).join("\n");
};
const emptyMessage = (matrix: Matrix): string => {
  if (matrix.type === "draft") {
    if (matrix.systems.length === 0) { return "No systems in this draft."; }
    return "No proposed changes.";
  }
  if (matrix.systems.length === 0) { return "No systems in this observation."; }
  return "No recorded connections.";
};
const headingFor = ({ name, pair, layer }: Selection): string => {
  let title = name;
  if (pair) { title += `  ${pair.join(" x ")}`; }
  if (typeof layer === "string") { title += `  layer ${layer}`; }
  return `${wrap(title)}\n`;
};
const show = (selection: Selection): string => {
  const { pair, matrix } = selection;
  const heading = headingFor(selection);
  if (pair) { return heading + details(matrix); }
  if (matrix.entries.length > 0) { return heading + overview(matrix.entries, false); }
  return heading + emptyMessage(matrix);
};
const hit = ({ type, name, entries }: Hit): string => {
  const label = `${type} ${name}`;
  if (entries) { return `${label}\n${overview(entries, true)}`; }
  return label;
};
const results = ({ records, failures }: Results): string => {
  if (records.length === 0 && failures.length === 0) { return "No matches."; }
  if (records[0]?.entries) { return records.map(row => hit(row)).join("\n\n"); }
  return records.map(row => hit(row)).join("\n");
};
const render = (result: Result): string => {
  if ("names" in result) { return result.names.join("\n"); }
  if ("records" in result) { return results(result); }
  if ("matrix" in result) { return show(result); }
  if (result.operation.endsWith(" add")) { return result.id ?? ""; }
  return "";
};
export { render };
