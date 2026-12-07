import type { AshtrayDraft } from "./snapshots";
import { CellChanges } from "./cell-changes";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { optionalAttribute } from "./optional-attribute";

const DraftCell = ({ sameSystem, entries, showReferences, openLink, review, openConnection, toggle }: {
  readonly sameSystem: boolean;
  readonly entries?: AshtrayDraft["changes"];
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly openConnection: number | false;
  readonly toggle: (connectionId: number) => void;
}): React.ReactNode => <td className={optionalAttribute(sameSystem, "ashtray-same-system")}>
  <CellChanges entries={entries} showReferences={showReferences} openLink={openLink}
    review={review} openConnection={openConnection} toggle={toggle} />
</td>;

export { DraftCell };
