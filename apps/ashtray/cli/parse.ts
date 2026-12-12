import type { Command, Request } from "../core/commands";
import { UsageError, flagLabel, help, versionText } from "./help";
import { checkRequest, commands, groups } from "../core/commands";

const showHelp = (word: string): boolean => word === "-h" || word === "--help";
const flagKey = (option: string, spec: Command): string => {
  const prefixLength = 2;
  const key = option.slice(prefixLength);
  if (key === "text" && spec.flags.includes("objective")) { return "objective"; }
  if (!option.startsWith("--") || !spec.flags.includes(key)) {
    throw new UsageError(spec.path, `unexpected argument '${option}' found`);
  }
  return key;
};
const optionLike = (value: string): boolean => value.startsWith("-") && value !== "-";
class Arguments {
  private readonly spec: Command;
  private readonly parameters: readonly string[];
  private readonly args: Record<string, string> = {};
  private readonly seen = new Set<string>();
  private index = 0;
  private position = 0;
  private flags = true;

  public constructor(spec: Command, parameters: readonly string[]) {
    this.spec = spec;
    this.parameters = parameters;
  }
  private value(key: string): string {
    const value = this.parameters.at(this.index);
    if (typeof value !== "string" || optionLike(value)) {
      if (key === "pair" && typeof this.args.system_a === "string") {
        throw new UsageError(this.spec.path, `2 values required for '${flagLabel(key)}' but 1 was provided`);
      }
      throw new UsageError(this.spec.path, `a value is required for '${flagLabel(key)}' but none was supplied`);
    }
    this.index += 1;
    return value;
  }
  private flag(token: string): void {
    const [option, ...rest] = token.split("=");
    const key = flagKey(option, this.spec);
    if (this.seen.has(key)) {
      throw new UsageError(this.spec.path, `the argument '${flagLabel(key)}' cannot be used multiple times`);
    }
    this.seen.add(key);
    this.setFlag(key, rest);
  }
  private setFlag(key: string, rest: readonly string[]): void {
    if (key === "regex") {
      if (rest.length > 0) {
        throw new UsageError(this.spec.path, `unexpected value '${rest.join("=")}' for '--regex' found; no more were expected`);
      }
      this.args.regex = "true";
      return;
    }
    let first = rest.join("=");
    if (rest.length === 0) { first = this.value(key); }
    this.assign(key, first);
  }
  private assign(key: string, first: string): void {
    if (key !== "pair") { this.args[key] = first; return; }
    this.args.system_a = first;
    this.args.system_b = this.value(key);
  }
  private positional(token: string): void {
    const key = this.spec.positional.at(this.position);
    if (typeof key !== "string") { throw new UsageError(this.spec.path, `unexpected argument '${token}' found`); }
    this.args[key] = token;
    this.position += 1;
  }
  private checkMissing(): void {
    const missing = this.spec.positional.slice(this.position).map(key => `<${key.toUpperCase()}>`);
    if (this.spec.flags.includes("json") && !this.seen.has("json")) { missing.push(flagLabel("json")); }
    if (this.spec.path.endsWith(" edit") && this.seen.size === 0) {
      missing.push(`<${this.spec.flags.map(key => flagLabel(key)).join("|")}>`);
    }
    if (missing.length > 0) {
      throw new UsageError(this.spec.path, `the following required arguments were not provided:\n  ${missing.join("\n  ")}`);
    }
  }
  private finish(): Request {
    this.checkMissing();
    const request = { args: this.args, command: this.spec };
    try { checkRequest(request); } catch (error) {
      if (!(error instanceof Error)) { throw error; }
      throw new UsageError(this.spec.path, error.message);
    }
    return request;
  }
  public parse(): Request | string {
    while (this.index < this.parameters.length) {
      const word = this.parameters[this.index];
      this.index += 1;
      if (this.flags && showHelp(word)) { return help(this.spec.path); }
      if (this.flags && word === "--") { this.flags = false; }
      else if (this.flags && optionLike(word)) { this.flag(word); }
      else { this.positional(word); }
    }
    return this.finish();
  }
}
const resolveCommand = (parent: string, token: string, tail: readonly string[]): Request | string => {
  const path = [parent, token].filter(Boolean).join(" ");
  const spec = commands.find(item => item.path === path);
  if (spec) { return new Arguments(spec, tail).parse(); }
  if (optionLike(token)) { throw new UsageError(parent, `unexpected argument '${token}' found`); }
  throw new UsageError(parent, `unrecognized subcommand '${token}'`);
};
const leaf = (parent: string, word: string, tail: readonly string[]): Request | string => {
  if (showHelp(word)) { return help(parent); }
  if (!parent && (word === "-V" || word === "--version")) { return versionText; }
  if (word === "help") {
    const path = [parent, ...tail].filter(Boolean).join(" ");
    if (!path || Object.hasOwn(groups, path) || commands.some(spec => spec.path === path)) { return help(path); }
    throw new UsageError(parent, `unrecognized subcommand '${tail.join(" ")}'`);
  }
  return resolveCommand(parent, word, tail);
};
const parse = (words: readonly string[]): Request | string => {
  let parent = "";
  for (const [index, word] of words.entries()) {
    const path = [parent, word].filter(Boolean).join(" ");
    if (!Object.hasOwn(groups, path)) {
      return leaf(parent, word, words.slice(index + 1));
    }
    parent = path;
  }
  throw new UsageError(parent);
};
export { parse };
