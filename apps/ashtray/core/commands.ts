import { isKind, kinds } from "./model";

const version = "0.1.8";
const groups: Readonly<Record<string, string>> = {
  change: "Record and revise proposed changes.",
  draft: "Manage your proposal drafts.",
  layer: "Manage the layers in a draft.",
  observation: "Record connections between systems.",
  "observation connection": "Record and revise connections between systems.",
  "observation system": "Manage the systems on both axes of an observation.",
  system: "Manage the systems on both axes of a draft.",
};
const options: Readonly<Record<string, string>> = {
  description: "Replace the description.",
  edge: "Match an objective, references, or connection description, ignoring case.",
  json: "Supply the saved JSON, or use - to read from standard input.",
  kind: "Move the entry to another change kind.",
  layer: "Select a layer.",
  objective: "Replace the objective. [aliases: --text]",
  pair: "Select either ordering of two systems.",
  references: "Record affected locations as plain text with one or more lines.",
  regex: "Treat each supplied pattern as a regular expression.",
  title: "Match part of the saved name, ignoring case.",
};
interface Command {
  readonly path: string;
  readonly summary: string;
  readonly positional: readonly string[];
  readonly flags: readonly string[];
}
const command = (path: string, summary: string, syntax = ""): Command => {
  const [parameters, flags = ""] = syntax.split("|");
  return { flags: flags.split(" ").filter(Boolean), path, positional: parameters.split(" ").filter(Boolean), summary };
};
const documentCommands = (group: string): Command[] => [
  command(`${group} create`, "Create an empty matrix.", "name"),
  command(`${group} set`, "Create or replace a matrix with its complete saved JSON.", "name|json"),
  command(`${group} list`, "List saved matrix names."),
  command(`${group} rename`, "Give the matrix a new name.", "name new"),
  command(`${group} delete`, "Delete the matrix and all its entries.", "name"),
];
const systemCommands = (group: string): Command[] => [
  command(`${group} add`, "Add a system to both axes.", "matrix name"),
  command(`${group} list`, "List systems in the matrix.", "matrix"),
  command(`${group} rename`, "Rename a system and preserve its entries.", "matrix old new"),
  command(`${group} delete`, "Delete a system that has no entries.", "matrix name"),
];
const commands: readonly Command[] = [
  command("search", "Browse saved drafts and observations, or find matching entries.", "|title edge regex"),
  ...documentCommands("draft"),
  command("draft show", "Show changes across the draft, for one system pair, or in one layer.", "name|pair layer"),
  ...documentCommands("observation"),
  command("observation show", "Show the overview, or read the connections for one system pair.", "name|pair"),
  ...systemCommands("system"),
  ...systemCommands("observation system"),
  command("layer add", "Add an empty layer to the draft.", "draft name"),
  command("layer list", "List the layers in the draft.", "draft"),
  command("layer rename", "Rename a layer and preserve its changes.", "draft old new"),
  command("layer delete", "Delete an empty layer from a draft with multiple layers.", "draft name"),
  command("change add", "Record a proposed change and print its ID.", "draft system_a system_b kind objective|layer references"),
  command("change edit", "Revise an entry by ID, preserving any omitted fields.", "draft id|objective references kind pair layer"),
  command("change delete", "Withdraw the entry from the draft.", "draft id"),
  command("observation connection add", "Record a connection and print its ID.", "observation system_a system_b description"),
  command("observation connection edit", "Revise a connection by ID. Supply at least one field.", "observation id|description pair"),
  command("observation connection delete", "Delete one recorded connection.", "observation id"),
];

type Input = Readonly<Partial<Record<string, string>>>;
interface Request {
  readonly command: Command;
  readonly args: Input;
}
const required = (args: Input, field: string): string => {
  const value = args[field];
  if (typeof value !== "string") { throw new TypeError(`missing ${field}`); }
  return value;
};
const readOnly = ({ path }: Command): boolean => path === "search" || path.endsWith(" list") || path.endsWith(" show");
const kindLabel = (spec: Command): string => {
  if (spec.flags.includes("kind")) { return "--kind <KIND>"; }
  return "<KIND>";
};
const checkRequest = ({ command: spec, args }: Request): void => {
  for (const field of spec.positional) { required(args, field); }
  if (spec.flags.includes("json")) { required(args, "json"); }
  if (spec.path.endsWith(" edit") && !spec.flags.some(flag => Object.hasOwn(args, flag) || (flag === "pair" && Object.hasOwn(args, "system_a")))) {
    throw new Error(`specify at least one of ${spec.flags.map(flag => `--${flag}`).join(", ")}`);
  }
  if (typeof args.kind === "string" && !isKind(args.kind)) {
    throw new Error(`invalid value '${args.kind}' for '${kindLabel(spec)}'\n  [possible values: ${kinds.join(", ")}]`);
  }
};
export { type Command, type Input, type Request, checkRequest, commands, groups, options, readOnly, required, version };
