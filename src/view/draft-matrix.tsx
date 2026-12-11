import type { AshtrayDraft } from "./snapshots";
import { AshtrayMatrix } from "./ashtray-matrix";
import { CellChanges } from "./cell-changes";
import { DraftMatrixAxis } from "./draft-matrix-axis";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { labels } from "./labels";
import { useDraftMatrixWheel } from "./use-draft-matrix-wheel";

type AshtrayChange = AshtrayDraft["changes"][number];

const matrixWindowSize = 3;

const emptyMatrixLabel = (systems: readonly string[]): string => {
  if (systems.length === 0) { return labels.noSystemsInThisDraft; }
  return labels.noChanges;
};

const useMatrixAxis = (total: number): {
  readonly lastOffset: number;
  readonly offset: number;
  readonly select: (offset: number) => void;
} => {
  const [selected, setSelected] = React.useState(0);
  const lastOffset = Math.max(0, total - matrixWindowSize);
  return { lastOffset, offset: Math.min(selected, lastOffset), select: setSelected };
};

const DraftMatrix = ({ systems, changes, layer, showReferences, openLink, review }: {
  readonly systems: readonly string[];
  readonly changes: readonly AshtrayChange[];
  readonly layer: string;
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
}): React.ReactNode => {
  const { rowSystems, columnSystems } = React.useMemo(() => {
    const rows = new Set<string>();
    const columns = new Set<string>();
    for (const { pair: [row, column] } of changes) {
      rows.add(row);
      columns.add(column);
    }
    return { columnSystems: [...columns].toSorted(), rowSystems: [...rows].toSorted() };
  }, [changes]);
  const rows = useMatrixAxis(rowSystems.length);
  const columns = useMatrixAxis(columnSystems.length);
  const tableRef = useDraftMatrixWheel(rows.offset, rows.lastOffset, rows.select);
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
    <AshtrayMatrix rowSystems={rowSystems} columnSystems={columnSystems} entries={changes} caption={`${labels.changesBySystem}${layer}`}
      rowOffset={rows.offset} columnOffset={columns.offset} windowSize={matrixWindowSize} empty={emptyMatrixLabel(systems)} renderCell={renderCell}
      tableRef={tableRef} />
    {(rows.lastOffset > 0 || columns.lastOffset > 0) && <nav className="draft-matrix-navigation" aria-label="Matrix navigation">
      {columns.lastOffset > 0 && <DraftMatrixAxis axis="columns" total={columnSystems.length} offset={columns.offset}
        size={matrixWindowSize} select={columns.select} />}
      {rows.lastOffset > 0 && <DraftMatrixAxis axis="rows" total={rowSystems.length} offset={rows.offset}
        size={matrixWindowSize} select={rows.select} />}
    </nav>}
  </>;
};

export { DraftMatrix };
