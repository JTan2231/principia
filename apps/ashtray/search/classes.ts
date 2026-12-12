import { asciiClass, asciiMax, decimal, folded, negate, property, whitespace, word } from "./unicode";
import type { Predicate } from "./unicode";
import type { Scanner } from "./scanner";
import { maxNesting } from "./scanner";

type Atom = number | Predicate;
const radix = 16;
const maxPoint = 0x10_FF_FF;
const widths: Readonly<Record<string, number>> = { U: 8, u: 4, x: 2 };
const escapes: Readonly<Record<string, string>> = {
  a: "\u0007", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v",
};
const perl: Readonly<Record<string, Predicate>> = { d: decimal, s: whitespace, w: word };
const basic: Readonly<Record<string, string>> = { d: "digit", s: "space", w: "word" };
const pointOf = (value: string): number => value.codePointAt(0) ?? 0;
const literal = (point: number): Predicate => other => other === point;
const testAtom = (atom: Atom, flags: string): Predicate => {
  if (typeof atom === "number") { return folded(literal(atom), flags); }
  return atom;
};
const complement = (test: Predicate, negative: boolean): Predicate => {
  if (negative) { return negate(test); }
  return test;
};
const hexDigits = (scan: Scanner, kind: string): string => {
  let digits = "";
  if (scan.eat("{")) { digits = scan.until("}"); }
  else {
    for (let index = 0; index < widths[kind]; index += 1) { digits += scan.take(); }
  }
  return digits;
};
const hex = (scan: Scanner, kind: string): number => {
  const digits = hexDigits(scan, kind);
  if (!/^[a-fA-F0-9]+$/u.test(digits)) { throw new Error("invalid hexadecimal digit"); }
  const point = Number.parseInt(digits, radix);
  if (point > maxPoint || !String.fromCodePoint(point).isWellFormed()) { throw new Error("invalid Unicode codepoint"); }
  if (!scan.flags.includes("u") && kind === "x" && point > asciiMax) {
    throw new Error("pattern can match invalid UTF-8");
  }
  return point;
};
const propertyName = (scan: Scanner): string => {
  if (scan.eat("{")) { return scan.until("}"); }
  return scan.take();
};
const unicodeClass = (scan: Scanner, negative: boolean): Predicate => {
  if (!scan.flags.includes("u")) { throw new Error("Unicode not allowed here"); }
  const name = propertyName(scan);
  return complement(folded(property(name), scan.flags), name.includes("!=") !== negative);
};
const perlClass = (name: string, flags: string): Predicate => {
  const kind = name.toLowerCase();
  if (!flags.includes("u")) {
    if (kind !== name) { throw new Error("pattern can match invalid UTF-8"); }
    return asciiClass(basic[kind]);
  }
  return complement(perl[kind], kind !== name);
};
const escapedLiteral = (char: string): number => {
  if (Object.hasOwn(escapes, char)) { return pointOf(escapes[char]); }
  if (/\d/u.test(char)) { throw new Error("backreferences are not supported"); }
  if (/[a-zA-Z]/u.test(char) || pointOf(char) > asciiMax) { throw new Error("unrecognized escape sequence"); }
  return pointOf(char);
};
const escape = (scan: Scanner): Atom => {
  if (!scan.peek()) { throw new Error("incomplete escape sequence, reached end of pattern prematurely"); }
  const char = scan.take();
  if (Object.hasOwn(widths, char)) { return hex(scan, char); }
  if (char === "p" || char === "P") { return unicodeClass(scan, char === "P"); }
  if (Object.hasOwn(perl, char.toLowerCase())) { return perlClass(char, scan.flags); }
  return escapedLiteral(char);
};
const member = (scan: Scanner): Atom => {
  if (scan.eat("\\")) { return escape(scan); }
  return pointOf(scan.take());
};
const setOperator = (scan: Scanner): string => {
  const char = scan.peek();
  if (char && "&-~".includes(char) && scan.peek(1) === char) { return char; }
  return "";
};
const combine = (left: Predicate, right: Predicate, operator: string): Predicate => {
  if (operator === "&") { return point => left(point) && right(point); }
  if (operator === "-") { return point => left(point) && !right(point); }
  return point => left(point) !== right(point);
};
const range = (scan: Scanner, start: Atom): Predicate => {
  if (scan.peek() !== "-" || setOperator(scan) || scan.peek(1) === "]" || scan.peek(1) === "[") {
    return testAtom(start, scan.flags);
  }
  scan.take();
  scan.skip();
  const last = member(scan);
  if (typeof start !== "number" || typeof last !== "number") { throw new TypeError("invalid range boundary"); }
  if (start > last) { throw new Error("invalid character class range, the start must be <= the end"); }
  return folded(point => point >= start && point <= last, scan.flags);
};
class Brackets {
  private readonly scan: Scanner;
  public constructor(scan: Scanner) { this.scan = scan; }
  private nested(depth: number): Predicate {
    const { scan } = this;
    if (!scan.eat(":")) { return this.parse(depth + 1); }
    const negative = scan.eat("^");
    const name = scan.until(":");
    if (!scan.eat("]")) { throw new Error("invalid ASCII class"); }
    return complement(folded(asciiClass(name), scan.flags), negative);
  }
  private term(depth: number): Predicate {
    const { scan } = this;
    if (scan.eat("[")) { return this.nested(depth); }
    const atom = member(scan);
    scan.skip();
    return range(scan, atom);
  }
  private union(depth: number, first: boolean): Predicate {
    const tests: Predicate[] = [];
    if (first) {
      while (this.scan.eat("-")) { tests.push(literal(pointOf("-"))); }
      if (tests.length === 0 && this.scan.eat("]")) { tests.push(literal(pointOf("]"))); }
    }
    while (this.scan.peek() && this.scan.peek() !== "]" && !setOperator(this.scan)) {
      tests.push(this.term(depth));
      this.scan.skip();
    }
    return point => tests.some(test => test(point));
  }
  private sets(depth: number): Predicate {
    const { scan } = this;
    let result = this.union(depth, true);
    while (setOperator(scan)) {
      const operator = scan.take();
      scan.take();
      scan.skip();
      result = combine(result, this.union(depth, false), operator);
    }
    return result;
  }
  private negative(): boolean {
    this.scan.skip();
    const negative = this.scan.eat("^");
    this.scan.skip();
    return negative;
  }
  public parse(depth: number): Predicate {
    if (depth > maxNesting) { throw new Error("exceeded the maximum nesting limit"); }
    const negative = this.negative();
    const result = this.sets(depth);
    if (!this.scan.eat("]")) { throw new Error("unclosed character class"); }
    if (negative && !this.scan.flags.includes("u")) { throw new Error("pattern can match invalid UTF-8"); }
    return complement(result, negative);
  }
}
export { Brackets, escape, pointOf, testAtom };
