const maximum = 80;
const minimumCell = 2;
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const width = (text: string): number => Bun.stringWidth(text);
const controls: Readonly<Record<string, string>> = { "\0": String.raw`\0`, "\t": String.raw`\t`, "\r": String.raw`\r` };
const hexadecimal = 16;
const printable = (text: string): string => text.replaceAll(/\p{Cc}/gu, char => {
  if (char === "\n") { return char; }
  return controls[char] ?? `\\u{${char.codePointAt(0)?.toString(hexadecimal)}}`;
});
const breakAt = (current: string, segment: string): readonly [string, string] => {
  const combined = current + segment;
  const space = combined.lastIndexOf(" ");
  if (space > 0) { return [combined.slice(0, space), combined.slice(space + 1)]; }
  return [current, segment];
};
const finishLine = (lines: readonly string[], current: string): readonly string[] => {
  if (current || lines.length === 0) { return [...lines, current]; }
  return lines;
};
const wrapLine = (line: string, limit: number): readonly string[] => {
  const lines: string[] = [];
  let current = "";
  for (const { segment } of segmenter.segment(line)) {
    if (current && width(current + segment) > limit) {
      const [head, tail] = breakAt(current, segment);
      lines.push(head);
      current = tail;
    } else { current += segment; }
  }
  return finishLine(lines, current);
};
const wrap = (text: string, prefix = "", limit = maximum): string => {
  const indent = width(prefix);
  const lines = text.split("\n").flatMap(line => wrapLine(line, Math.max(minimumCell, limit - indent)));
  return prefix + lines.join(`\n${" ".repeat(indent)}`);
};
const diagnostic = (text: string): string => wrap(printable(text));
export { diagnostic, maximum, minimumCell, printable, segmenter, width, wrap };
