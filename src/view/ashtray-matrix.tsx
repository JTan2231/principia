import type React from "react";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

interface MatrixEntry {
  readonly id: number;
  readonly pair: readonly [string, string];
}

const groupByPair = <Entry extends MatrixEntry>(entries: readonly Entry[]): ReadonlyMap<string, readonly Entry[]> => {
  const byPair = new Map<string, Entry[]>();
  for (const entry of entries.toSorted((left, right) => left.id - right.id)) {
    const pair = entry.pair.join(":");
    const group = byPair.get(pair) ?? [];
    group.push(entry);
    byPair.set(pair, group);
  }
  return byPair;
};

const cellContent = (content: React.ReactNode, windowSize?: number): React.ReactNode => {
  if (typeof windowSize === "number") { return <div className="draft-matrix-cell">{content}</div>; }
  return content;
};

const AshtrayMatrix = <Entry extends MatrixEntry>({
  rowSystems, columnSystems, entries, caption, empty, renderCell, rowOffset = 0, columnOffset = 0, tableRef, windowSize,
}: {
  readonly rowSystems: readonly string[];
  readonly columnSystems: readonly string[];
  readonly rowOffset?: number;
  readonly columnOffset?: number;
  readonly windowSize?: number;
  readonly entries: readonly Entry[];
  readonly caption: string;
  readonly empty: string;
  readonly renderCell: (entries?: readonly Entry[]) => React.ReactNode;
  readonly tableRef?: React.RefObject<HTMLTableElement | null>;
}): React.ReactNode => {
  if (rowSystems.length === 0 || columnSystems.length === 0) { return <p className="ashtray-empty">{empty}</p>; }

  const byPair = groupByPair(entries);
  const visibleRows = rowSystems.slice(rowOffset, rowOffset + (windowSize ?? rowSystems.length));
  const visibleColumns = columnSystems.slice(columnOffset, columnOffset + (windowSize ?? columnSystems.length));
  const headings = visibleColumns.map(system => <th scope="col" key={system}
    title={optionalAttribute(typeof windowSize === "number", system)}>{system}</th>);
  const rows = visibleRows.map(row => <tr key={row}>
    <th scope="row">{cellContent(row, windowSize)}</th>
    {visibleColumns.map(column => {
      // Ashtray pairs are unordered. Show each one where the system names appear in ascending order.
      if (row > column) { return <td key={column} className="ashtray-mirrored-cell" aria-hidden="true" />; }
      const content = renderCell(byPair.get(`${row}:${column}`));
      return <td key={column} className={optionalAttribute(row === column, "ashtray-same-system")}>
        {cellContent(content, windowSize)}
      </td>;
    })}
  </tr>);
  const header = <thead><tr><th scope="col">{labels.systems}</th>{headings}</tr></thead>;
  return <table className="ashtray-matrix" ref={tableRef}>
    <caption className="visually-hidden">{caption}</caption>
    {header}
    <tbody>{rows}</tbody>
  </table>;
};

export { AshtrayMatrix };
