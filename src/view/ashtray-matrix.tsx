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

const AshtrayMatrix = <Entry extends MatrixEntry>({ systems, entries, caption, empty, renderCell }: {
  readonly systems: readonly string[];
  readonly entries: readonly Entry[];
  readonly caption: string;
  readonly empty: string;
  readonly renderCell: (entries?: readonly Entry[]) => React.ReactNode;
}): React.ReactNode => {
  if (systems.length === 0) { return <p className="ashtray-empty">{empty}</p>; }

  const byPair = groupByPair(entries);
  const headings = systems.map(system => <th scope="col" key={system}>{system}</th>);
  const rows = systems.map((row, rowIndex) => <tr key={row}>
    <th scope="row">{row}</th>
    {systems.map((column, columnIndex) => {
      // Ashtray pairs are unordered. Show each one where the system names appear in ascending order.
      if (rowIndex > columnIndex) { return <td key={column} className="ashtray-mirrored-cell" aria-hidden="true" />; }
      return <td key={column} className={optionalAttribute(row === column, "ashtray-same-system")}>
        {renderCell(byPair.get(`${row}:${column}`))}
      </td>;
    })}
  </tr>);
  const header = <thead><tr><th scope="col">{labels.systems}</th>{headings}</tr></thead>;
  return <table className="ashtray-matrix">
    <caption className="visually-hidden">{caption}</caption>
    {header}
    <tbody>{rows}</tbody>
  </table>;
};

export { AshtrayMatrix };
