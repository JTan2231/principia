import { maximum, minimumCell, width } from "./text";
import { cellLines } from "./cell";

type Row = readonly string[];
const draftLimit = 40;
const columnGap = 2;
const usefulSaving = 3;

const widest = (cells: Row, limit = Infinity): number => {
  let size = 0;
  for (const cell of cells) {
    for (const line of cellLines(cell, limit)) { size = Math.max(size, width(line)); }
  }
  return size;
};
const capped = (sizes: readonly number[], available: number): number[] => {
  let cap = draftLimit;
  while (cap > minimumCell) {
    let used = 0;
    for (const size of sizes) { used += Math.min(size, cap); }
    if (used <= available) { break; }
    cap -= 1;
  }
  return sizes.map(size => Math.min(size, cap));
};

// Give short columns their natural width and reclaim space after wrapping.
// Divide the rest evenly from left to right.
class Layout {
  private remaining: number;
  private readonly columns: readonly Row[];
  private readonly open: Set<number>;
  private readonly sizes: number[];

  public constructor(columns: readonly Row[], available: number) {
    this.remaining = available;
    this.columns = columns;
    this.open = new Set(columns.keys());
    this.sizes = columns.map(column => widest(column));
  }

  private fix(index: number, size: number): void {
    this.sizes[index] = size;
    this.remaining -= size;
    this.open.delete(index);
  }

  private allocateColumn(index: number, wrapped: boolean): void {
    const average = Math.floor(this.remaining / this.open.size);
    if (wrapped) {
      const size = widest(this.columns[index], Math.max(average, 1));
      if (average - size >= usefulSaving) { this.fix(index, size); }
    } else if (this.sizes[index] <= average) { this.fix(index, this.sizes[index]); }
  }

  private allocate(wrapped: boolean): void {
    for (;;) {
      const count = this.open.size;
      for (const index of this.open) {
        this.allocateColumn(index, wrapped);
      }
      if (this.open.size === count) { break; }
    }
  }

  public widths(): number[] {
    this.allocate(false);
    this.allocate(true);
    for (const index of this.open) {
      this.fix(index, Math.max(1, Math.ceil(this.remaining / this.open.size)));
    }
    return this.sizes;
  }
}
const fit = (rows: readonly Row[], draft: boolean): { gap: number; widths: number[] } => {
  const columns = rows[0].map((_header, index) => rows.map(row => row[index]));
  const terminal = (process.stdout.isTTY && process.stdout.columns) || Infinity;
  const count = columns.length;
  let gap = columnGap;
  if (!draft) {
    const layout = new Layout(columns, Math.min(maximum, terminal) - count * gap);
    return { gap, widths: layout.widths() };
  }
  if (terminal < count * minimumCell + (count - 1) * gap) { gap = 1; }
  return { gap, widths: capped(columns.map((column: Row) => widest(column)), terminal - (count - 1) * gap) };
};
const table = (rows: readonly Row[], draft = false): string => {
  const { gap, widths } = fit(rows, draft);
  const lines: string[] = [];
  for (const row of rows) {
    const cells = row.map((cell, index) => cellLines(cell, widths[index]));
    const height = Math.max(...cells.map((cell: Row) => cell.length));
    for (let line = 0; line < height; line += 1) {
      const parts = cells.map((cell: Row, index) => {
        const value = cell[line] ?? "";
        return value + " ".repeat(Math.max(0, widths[index] - width(value)));
      });
      lines.push(parts.join(" ".repeat(gap)).trimEnd());
    }
  }
  return lines.join("\n");
};
export { table };
