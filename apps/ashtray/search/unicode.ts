import { aliases, folds, ranges } from "./unicode-data";

type Predicate = (point: number) => boolean;
const radix = 36;
const asciiMax = 127;
const end = -1;
const two = 2;
const values = (source: string): number[] => source.split(".").map(part => Number.parseInt(part, radix));
const rows = (source: string): ReadonlyMap<string, string> => new Map(source.split("\n").map(line => {
  const [key, value] = line.split(":");
  return [key, value];
}));
const properties = rows(ranges);
const names = rows(aliases);
const equivalents = new Map<number, readonly number[]>();
for (const row of folds.split("\n")) {
  const points = values(row);
  for (const point of points) { equivalents.set(point, points); }
}
const foldText = (text: string): string => {
  let folded = "";
  for (const scalar of text) {
    const point = scalar.codePointAt(0) ?? end;
    folded += String.fromCodePoint(equivalents.get(point)?.[0] ?? point);
  }
  return folded;
};
const folded = (test: Predicate, flags: string): Predicate => {
  if (!flags.includes("i")) { return test; }
  const unicode = flags.includes("u");
  return point => test(point) || ((unicode || point <= asciiMax) &&
    Boolean(equivalents.get(point)?.some(other => (unicode || other <= asciiMax) && test(other))));
};
const negate = (test: Predicate): Predicate => point => !test(point);
const contains = (bounds: readonly number[], point: number): boolean => {
  let low = 0;
  let high = bounds.length;
  while (low < high) {
    const mid = Math.floor((high + low) / two);
    if (bounds[mid] > point) { high = mid; }
    else { low = mid + 1; }
  }
  return low % two === 1;
};
const decoded = new Map<string, Predicate>();
const unpack = (data: string): readonly number[] => {
  let offset = 0;
  return values(data).map(delta => {
    offset += delta;
    return offset;
  });
};
const rangeTest = (key: string): Predicate => {
  const existing = decoded.get(key);
  if (existing) { return existing; }
  const data = properties.get(key);
  if (typeof data !== "string") { throw new TypeError("Unicode property not found"); }
  const bounds = unpack(data);
  const test = (point: number): boolean => contains(bounds, point);
  decoded.set(key, test);
  return test;
};
const normalize = (text: string): string => text.toLowerCase().replace(/^is/u, "").replaceAll(/[ _-]/gu, "");
const propertyKey = (name: string, value: string): string => `${name}=${names.get(`${name}=${value}`) ?? value}`;
const canonical = (source: string): string => {
  const [field, value] = source.split(/!=|=|:/u).map(part => normalize(part));
  const key = names.get(field) ?? field;
  if (typeof value === "string") { return propertyKey(key, value); }
  if (properties.has(key) && key !== "perlword") { return key; }
  const category = propertyKey("generalcategory", field);
  if (properties.has(category) || ["any", "assigned", "ascii"].includes(field)) { return category; }
  return propertyKey("script", field);
};
const agePrefix = "age=v";
const ageTest = (key: string): Predicate => {
  if (!properties.has(key)) { throw new Error("Unicode property value not found"); }
  const age = Number(key.slice(agePrefix.length));
  const tests = [...properties.keys()].filter(name => name.startsWith(agePrefix) &&
    Number(name.slice(agePrefix.length)) <= age).map(name => rangeTest(name));
  return point => tests.some(test => test(point));
};
const property = (source: string): Predicate => {
  const key = canonical(source);
  if (key.startsWith(agePrefix)) { return ageTest(key); }
  if (key === "generalcategory=ascii") { return point => point <= asciiMax; }
  if (key === "generalcategory=any") { return () => true; }
  if (key === "generalcategory=assigned") { return negate(rangeTest("generalcategory=unassigned")); }
  return rangeTest(key);
};
const word = rangeTest("perlword");
const decimal = rangeTest("generalcategory=decimalnumber");
const whitespace = rangeTest("whitespace");
const asciiClass = (name: string): Predicate => {
  const firstPrintable = 32;
  if (name === "ascii") { return point => point >= 0 && point <= asciiMax; }
  if (name === "cntrl") { return point => (point >= 0 && point < firstPrintable) || point === asciiMax; }
  const classes: Readonly<Record<string, RegExp>> = {
    alnum: /[a-zA-Z0-9]/u, alpha: /[a-zA-Z]/u, blank: /[ \t]/u,
    digit: /\d/u, graph: /[!-~]/u, lower: /[a-z]/u, print: /[ -~]/u,
    punct: /[!-/:-@[-`{-~]/u, space: /[ \t\n\v\f\r]/u, upper: /[A-Z]/u, word: /\w/u, xdigit: /[\da-fA-F]/u,
  };
  if (!Object.hasOwn(classes, name)) { throw new Error("invalid ASCII class"); }
  return point => point >= 0 && point <= asciiMax && classes[name].test(String.fromCodePoint(point));
};
export { type Predicate, asciiClass, asciiMax, decimal, end, foldText, folded, negate, property, whitespace, word };
