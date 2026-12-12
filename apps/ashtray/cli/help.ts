import { commands, groups, options, version } from "../core/commands";
import { maximum, printable, width, wrap } from "../display/text";
import type { Command } from "../core/commands";
import { kinds } from "../core/model";

const title = "Record system connections and propose changes in a matrix";
const helpOption = "-h, --help";
const versionText = `ashtray ${version}`;
const flagNames: Readonly<Record<string, string>> = {
  edge: "TEXT", objective: "TEXT", pair: "SYSTEM_A> <SYSTEM_B", references: "TEXT", title: "TEXT",
};
const flagLabel = (key: string): string => {
  if (key === "regex") { return "--regex"; }
  return `--${key} <${flagNames[key] ?? key.toUpperCase()}>`;
};
const usage = (path: string): string => {
  const name = `ashtray [--store <PATH>] ${path}`.trimEnd();
  const spec = commands.find(command => command.path === path);
  if (!spec) { return `${name} <COMMAND>`; }
  const args = spec.positional.map(field => `<${field.toUpperCase()}>`);
  if (spec.flags.includes("json")) { args.unshift(flagLabel("json")); }
  else if (path.endsWith(" edit")) { args.push(`<${spec.flags.map(flag => flagLabel(flag)).join("|")}>`); }
  else if (spec.flags.length > 0) { args.unshift("[OPTIONS]"); }
  return [name, ...args].join(" ");
};
const choices = `[possible values: ${kinds.join(", ")}]`;
const layerHelp = (path: string): string => {
  if (path.endsWith(" edit")) { return "Move the entry to another layer."; }
  if (path.endsWith(" add")) { return "Select the layer. Required when the draft has multiple layers."; }
  return "Show changes in this layer.";
};
const changeHelp: Readonly<Record<string, string>> = {
  kind: `${options.kind} ${choices}`,
  pair: "Move the entry to another system pair.",
  references: "Replace the references block. Supply an empty value to clear it.",
};
const flagHelp = (path: string, flag: string): string => {
  if (path === "observation connection edit") { return ""; }
  if (path === "change edit" && Object.hasOwn(changeHelp, flag)) { return changeHelp[flag]; }
  if (flag === "layer") { return layerHelp(path); }
  return options[flag];
};
const argumentHelp: Readonly<Record<string, string>> = {
  kind: choices,
  objective: "State the intended change in one line.",
};
type Row = readonly [string, string];
const sections = (spec: Command | undefined, path: string): Row[] => {
  if (spec) { return spec.positional.map(field => [`<${field.toUpperCase()}>`, argumentHelp[field] ?? ""]); }
  let prefix = "";
  if (path) { prefix = `${path} `; }
  const children = commands.filter(child => child.path.startsWith(prefix) && !child.path.slice(prefix.length).includes(" "));
  const order = ["draft", "observation", "system", "layer", "change", "observation system", "observation connection"];
  const subgroups = order.filter(group => group.startsWith(prefix) && !group.slice(prefix.length).includes(" "));
  return [
    ...children.map(child => [child.path.slice(prefix.length), child.summary] as const),
    ...subgroups.map(group => [group.slice(prefix.length), groups[group]] as const),
    ["help", "Print this message or the help of the given subcommand(s)"],
  ];
};
const helpText = (text: string): string => text.replace(/\.(?= \[|$)/u, "");
const helpWidth = (): number => Math.min(maximum, (process.stdout.isTTY && process.stdout.columns) || maximum);
const block = (label: string, rows: readonly Row[]): string => {
  if (rows.length === 0) { return ""; }
  const padding = 2;
  const longest = Math.max(...rows.map(([key]) => width(key))) + padding;
  const taken = longest + padding;
  const limit = helpWidth();
  const threshold = 0.4;
  const separate = taken > limit * threshold && rows.some(([, text]) => width(helpText(text)) > limit - taken);
  const lines = rows.map(([key, text]) => {
    if (!text) { return `  ${key}`; }
    if (separate) { return `  ${key}\n${wrap(helpText(text), "          ", limit)}`; }
    return wrap(helpText(text), `  ${key.padEnd(longest)}`, limit);
  });
  return `\n\n${label}:\n${lines.join("\n")}`;
};
const help = (path: string): string => {
  const spec = commands.find(item => item.path === path);
  const description = spec?.summary ?? (groups[path] || title);
  const flags: Row[] = spec?.flags.map(field => [`    ${flagLabel(field)}`, flagHelp(path, field)]) ?? [];
  flags.push([helpOption, "Print help"]);
  if (!path) {
    flags.push(["-V, --version", "Print version"], ["    --store <PATH>", "Use an absolute store path. The default is ~/.ashtray."]);
  }
  let section = "Commands";
  if (spec) { section = "Arguments"; }
  return [
    wrap(helpText(description), "", helpWidth()), "\n\n", wrap(`Usage: ${usage(path)}`),
    block(section, sections(spec, path)), block("Options", flags),
  ].join("");
};
const color = (text: string, stderr: boolean): string => {
  const tty = (stderr && process.stderr.isTTY) || (!stderr && process.stdout.isTTY);
  if (!tty || Boolean(Bun.env.NO_COLOR) || Bun.env.TERM === "dumb") { return text; }
  return text.replaceAll(/^(?:Usage|Options|Arguments|Commands):/gmu, "\u001B[1;4m$&\u001B[0m")
    .replace(/^error:/u, "\u001B[1;31merror:\u001B[0m")
    .replaceAll(/--[a-z]+/gu, "\u001B[1m$&\u001B[0m");
};
const usageError = (path: string, reason: string): string => {
  if (!reason) { return help(path); }
  return `${wrap(printable(`error: ${reason}`))}\n\n${wrap(`Usage: ${usage(path)}`)}\n\nFor more information, try '--help'.`;
};
class UsageError extends Error {
  public override readonly name = "UsageError";
  public constructor(path: string, reason = "") { super(usageError(path, reason)); }
}
export { UsageError, color, flagLabel, help, versionText };
