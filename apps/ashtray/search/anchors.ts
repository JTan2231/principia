import { asciiClass, end, word } from "./unicode";
import type { Assertion } from "./machine";
import type { Predicate } from "./unicode";
import type { Scanner } from "./scanner";

const lf = 10;
const cr = 13;
const start: Assertion = before => before === end;
const stop: Assertion = (_before, after) => after === end;
const anchor = (symbol: string, flags: string): Assertion => {
  const multiline = flags.includes("m");
  const crlf = flags.includes("R");
  if (symbol === "A" || (symbol === "^" && !multiline)) { return start; }
  if (symbol === "z" || !multiline) { return stop; }
  if (symbol === "^") {
    return (before, after) => before === end || before === lf || (crlf && before === cr && after !== lf);
  }
  return (before, after) => after === end || (after === lf && (!crlf || before !== cr)) || (crlf && after === cr);
};
const wordBoundary = (kind: string, check: Predicate): Assertion => {
  switch (kind) {
    case "<": case "start": { return (left, right) => !check(left) && check(right); }
    case ">": case "end": { return (left, right) => check(left) && !check(right); }
    case "start-half": { return left => !check(left); }
    case "end-half": { return (_left, right) => !check(right); }
    case "b": { return (left, right) => check(left) !== check(right); }
    case "B": { return (left, right) => check(left) === check(right); }
    default: { throw new Error("invalid word boundary"); }
  }
};
const boundary = (symbol: string, scan: Scanner): Assertion => {
  if (symbol === "A" || symbol === "z") { return anchor(symbol, scan.flags); }
  let check = word;
  if (!scan.flags.includes("u")) { check = asciiClass("word"); }
  let kind = symbol;
  if (symbol === "b" && scan.peek() === "{" && /[a-z]/u.test(scan.peek(1))) {
    scan.take();
    kind = scan.until("}");
  }
  return wordBoundary(kind, check);
};
const dot = (flags: string): ((point: number) => boolean) => {
  if (!flags.includes("u")) { throw new Error("pattern can match invalid UTF-8"); }
  return point => flags.includes("s") || (point !== lf && (!flags.includes("R") || point !== cr));
};
export { anchor, boundary, dot };
