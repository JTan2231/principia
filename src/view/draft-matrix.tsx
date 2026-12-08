import type { AshtrayDraft } from "./snapshots";
import { AshtrayMatrix } from "./ashtray-matrix";
import { CellChanges } from "./cell-changes";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { labels } from "./labels";

type AshtrayChange = AshtrayDraft["changes"][number];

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
  const renderCell = React.useCallback((entries?: readonly AshtrayChange[]) => (
    <CellChanges entries={entries} showReferences={showReferences} openLink={openLink}
      review={review} openConnection={openConnection} toggle={toggle} />
  ), [openConnection, openLink, review, showReferences, toggle]);
  return <AshtrayMatrix systems={systems} entries={changes} caption={`${labels.changesBySystem}${layer}`}
    empty={labels.noSystemsInThisDraft} renderCell={renderCell} />;
};

export { DraftMatrix };
