import type { AshtrayDraft } from "./snapshots";
import { DraftCell } from "./draft-cell";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { labels } from "./labels";

type AshtrayChange = AshtrayDraft["changes"][number];

const groupByPair = (changes: readonly AshtrayChange[]): ReadonlyMap<string, readonly AshtrayChange[]> => {
  const byPair = new Map<string, AshtrayChange[]>();
  for (const change of changes.toSorted((left, right) => left.id - right.id)) {
    const pair = change.pair.join(":");
    const entries = byPair.get(pair) ?? [];
    entries.push(change);
    byPair.set(pair, entries);
  }
  return byPair;
};

const DraftMatrix = ({ systems, changes, layer, showReferences, openLink, review }: {
  readonly systems: readonly string[];
  readonly changes: readonly AshtrayChange[];
  readonly layer: string;
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
}): React.ReactNode => {
  const [openConnection, setOpenConnection] = React.useState<number | false>(false);
  const toggle = React.useCallback((connectionId: number) => {
    setOpenConnection(previous => {
      if (previous === connectionId) { return false; }
      return connectionId;
    });
  }, []);
  if (systems.length === 0) { return <p className="ashtray-empty">{labels.noSystemsInThisDraft}</p>; }

  const byPair = groupByPair(changes);
  const headings = systems.map(system => <th scope="col" key={system}>{system}</th>);
  const rows = systems.map((row, rowIndex) => <tr key={row}>
    <th scope="row">{row}</th>
    {systems.map((column, columnIndex) => {
      // Ashtray pairs are unordered. Show each one where the system names appear in ascending order.
      if (rowIndex > columnIndex) { return <td key={column} className="ashtray-mirrored-cell" aria-hidden="true" />; }
      return <DraftCell key={column} sameSystem={row === column} entries={byPair.get(`${row}:${column}`)}
        showReferences={showReferences} openLink={openLink} review={review} openConnection={openConnection} toggle={toggle} />;
    })}
  </tr>);
  const header = <thead><tr><th scope="col">{labels.systems}</th>{headings}</tr></thead>;
  return <table className="ashtray-matrix">
    <caption className="visually-hidden">{labels.changesBySystem}{layer}</caption>
    {header}
    <tbody>{rows}</tbody>
  </table>;
};

export { DraftMatrix };
