import { Brackets, escape, pointOf, testAtom } from "./classes";
import { Machine, matcher, sequence } from "./machine";
import { Scanner, maxNesting } from "./scanner";
import { anchor, boundary, dot } from "./anchors";
import type { Expression } from "./machine";
import { foldText } from "./unicode";

type Matcher = (text: string) => boolean;
const countLimit = 4_294_967_295;
const count = (scan: Scanner): number => {
  const digits = scan.consume(/\d/u);
  if (!digits) { throw new Error("repetition quantifier expects a valid decimal"); }
  const value = Number(digits);
  if (value > countLimit) { throw new Error("decimal literal invalid"); }
  return value;
};
const upper = (scan: Scanner): number => {
  if (!scan.eat(",")) { throw new Error("unclosed counted repetition"); }
  scan.skip();
  if (scan.eat("}")) { return Infinity; }
  const max = count(scan);
  scan.skip();
  if (!scan.eat("}")) { throw new Error("unclosed counted repetition"); }
  return max;
};
const counted = (scan: Scanner): readonly [number, number] => {
  scan.skip();
  const min = count(scan);
  scan.skip();
  if (scan.eat("}")) { return [min, min]; }
  return [min, upper(scan)];
};
const bounds = (scan: Scanner): readonly [number, number] => {
  const token = scan.take();
  if (token === "?") { return [0, 1]; }
  if (token === "+") { return [1, Infinity]; }
  if (token === "*") { return [0, Infinity]; }
  return counted(scan);
};
const flags = (scan: Scanner): string => {
  const enable = scan.consume(/[imsRUux]/u);
  const minus = scan.eat("-");
  const disable = scan.consume(/[imsRUux]/u);
  if (minus && !disable) { throw new Error("dangling flags negation operator"); }
  if (new Set(enable + disable).size !== enable.length + disable.length) { throw new Error("duplicate flag"); }
  if (!enable && !disable && scan.peek() !== ":") { throw new Error("unrecognized flag"); }
  return [...new Set(scan.flags + enable)].filter(flag => !disable.includes(flag)).join("");
};
class Parser {
  private readonly captures = new Set<string>();
  private readonly machine = new Machine();
  private readonly scan: Scanner;
  public constructor(scan: Scanner) { this.scan = scan; }

  private capture(): boolean {
    const name = this.scan.until(">");
    if (!/^[\p{L}_][\p{L}\p{N}_.[\]]*$/u.test(name)) { throw new Error("invalid capture group name"); }
    if (this.captures.has(name)) { throw new Error("duplicate capture group name"); }
    this.captures.add(name);
    return true;
  }
  private setFlags(): boolean {
    this.scan.flags = flags(this.scan);
    if (this.scan.eat(")")) { return false; }
    if (!this.scan.eat(":")) { throw new Error("unrecognized flag"); }
    return true;
  }
  private groupPrefix(): boolean {
    if (!this.scan.eat("?")) { return true; }
    if (this.scan.peek() === "P" && this.scan.peek(1) === "<") { this.scan.take(); }
    const named = this.scan.eat("<");
    if (this.scan.peek() === "=" || this.scan.peek() === "!") {
      throw new Error("look-around, including look-ahead and look-behind, is not supported");
    }
    if (named) { return this.capture(); }
    return this.setFlags();
  }
  private group(depth: number): Expression {
    const { scan } = this;
    const previous = scan.flags;
    if (!this.groupPrefix()) { return next => next; }
    const inner = this.parse(depth + 1);
    if (!scan.eat(")")) { throw new Error("unclosed group"); }
    scan.flags = previous;
    return inner;
  }
  private character(token: string): Expression {
    const { scan, machine } = this;
    if (token === "\\") {
      if (/[AzbB<>]/u.test(scan.peek())) { return machine.boundary(boundary(scan.take(), scan)); }
      return machine.scalar(testAtom(escape(scan), scan.flags));
    }
    if ("?*+{".includes(token)) { throw new Error("repetition operator missing expression"); }
    return machine.scalar(testAtom(pointOf(token), scan.flags));
  }
  private atom(depth: number): Expression {
    const token = this.scan.take();
    if (token === "(") { return this.group(depth); }
    if (token === "[") { return this.machine.scalar(new Brackets(this.scan).parse(depth)); }
    if (token === ".") { return this.machine.scalar(dot(this.scan.flags)); }
    if (token === "^" || token === "$") { return this.machine.boundary(anchor(token, this.scan.flags)); }
    return this.character(token);
  }
  private applyRepeat(expression: Expression): Expression {
    const [min, max] = bounds(this.scan);
    // Greed affects the selected span. Search only needs a matching field.
    this.scan.eat("?");
    this.scan.skip();
    return this.machine.repeat(expression, min, max);
  }
  private quantified(depth: number): Expression {
    let result = this.atom(depth);
    this.scan.skip();
    let repeats = depth;
    while (/[?*+{]/u.test(this.scan.peek())) {
      repeats += 1;
      if (repeats > maxNesting) { throw new Error("exceeded the maximum nesting limit"); }
      result = this.applyRepeat(result);
    }
    return result;
  }
  private branch(depth: number): Expression {
    const { scan } = this;
    scan.skip();
    const parts: Expression[] = [];
    while (scan.peek() && !")|".includes(scan.peek())) { parts.push(this.quantified(depth)); }
    return sequence(parts);
  }
  public parse(depth: number): Expression {
    if (depth > maxNesting) { throw new Error("exceeded the maximum nesting limit"); }
    const { scan } = this;
    const choices: Expression[] = [];
    do { choices.push(this.branch(depth)); } while (scan.eat("|"));
    if (depth === 0 && scan.peek()) { throw new Error("unopened group"); }
    return this.machine.either(choices);
  }
}
const compile = (source: string, field: string): Matcher => {
  const scan = new Scanner(source);
  try {
    return matcher(new Parser(scan).parse(0));
  } catch (error) {
    if (!(error instanceof Error)) { throw error; }
    const pointer = " ".repeat(Math.max(0, scan.position - 1));
    throw new Error(`invalid ${field} pattern: regex parse error:\n    ${source}\n    ${pointer}^\nerror: ${error.message}`, { cause: error });
  }
};
const pattern = (source: string | undefined, regex: boolean, field: string): Matcher | undefined => {
  if (typeof source !== "string") { return source; }
  if (!regex) {
    const literal = foldText(source);
    return text => foldText(text).includes(literal);
  }
  return compile(source, field);
};
export { pattern };
