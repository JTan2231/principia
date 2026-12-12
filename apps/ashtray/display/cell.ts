import { minimumCell, segmenter, width } from "./text";

class CellLines {
  private readonly limit: number;
  private readonly lines: string[] = [];
  private current = "";

  public constructor(limit: number) { this.limit = limit; }

  private flush(): void {
    if (this.current) { this.lines.push(this.current); }
    this.current = "";
  }

  private longWord(word: string): void {
    if (this.current && this.limit - width(this.current) - 1 <= minimumCell) { this.flush(); }
    if (this.current) { this.current += " "; }
    for (const { segment } of segmenter.segment(word)) {
      if (width(this.current + segment) > this.limit) { this.flush(); }
      this.current += segment;
    }
  }

  private append(word: string): void {
    if (width(word) > this.limit) { this.longWord(word); }
    else {
      if (this.current && width(this.current) + 1 + width(word) > this.limit) { this.flush(); }
      if (this.current) { this.current += " "; }
      this.current += word;
    }
    if (width(this.current) > this.limit - minimumCell) { this.flush(); }
  }

  public split(line: string): string[] {
    if (width(line) <= this.limit) { return [line]; }
    for (const word of line.split(" ")) { this.append(word); }
    this.flush();
    return this.lines;
  }
}
const cellLines = (cell: string, limit: number): string[] =>
  cell.split("\n").flatMap(line => new CellLines(limit).split(line));
export { cellLines };
