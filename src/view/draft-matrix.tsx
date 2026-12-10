import type { AshtrayDraft } from "./snapshots";
import { AshtrayMatrix } from "./ashtray-matrix";
import { CellChanges } from "./cell-changes";
import { DraftMatrixAxis } from "./draft-matrix-axis";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { labels } from "./labels";

type AshtrayChange = AshtrayDraft["changes"][number];

const matrixWindowSize = 3;

const DraftMatrix = ({ systems, changes, layer, showReferences, openLink, review }: {
  readonly systems: readonly string[];
  readonly changes: readonly AshtrayChange[];
  readonly layer: string;
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
}): React.ReactNode => {
  const [selectedRow, setSelectedRow] = React.useState(0);
  const [selectedColumn, setSelectedColumn] = React.useState(0);
  const lastOffset = Math.max(0, systems.length - matrixWindowSize);
  const rowOffset = Math.min(selectedRow, lastOffset);
  const columnOffset = Math.min(selectedColumn, lastOffset);
  const [openConnection, setOpenConnection] = React.useState<number | false>(false);
  const toggle = React.useCallback((connectionId: number) => {
    setOpenConnection(previous => {
      if (previous === connectionId) { return false; }
      return connectionId;
    });
  }, []);
  const renderCell = React.useCallback((entries?: readonly AshtrayChange[]) => (
    <CellChanges entries={entries} showReferences={showReferences} openLink={openLink}
      review={review} openConnection={openConnection} toggle={toggle} />
  ), [openConnection, openLink, review, showReferences, toggle]);
  return <>
    {lastOffset > 0 && <nav className="draft-matrix-navigation" aria-label="Matrix navigation">
      <DraftMatrixAxis axis="columns" total={systems.length} offset={columnOffset} size={matrixWindowSize} select={setSelectedColumn} />
      <DraftMatrixAxis axis="rows" total={systems.length} offset={rowOffset} size={matrixWindowSize} select={setSelectedRow} />
    </nav>}
    <AshtrayMatrix systems={systems} entries={changes} caption={`${labels.changesBySystem}${layer}`}
      rowOffset={rowOffset} columnOffset={columnOffset} windowSize={matrixWindowSize}
      empty={labels.noSystemsInThisDraft} renderCell={renderCell} />
  </>;
};

export { DraftMatrix };
