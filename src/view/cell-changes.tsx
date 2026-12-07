import type { AshtrayDraft } from "./snapshots";
import { DraftConnection } from "./draft-connection";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { labels } from "./labels";

type Entries = AshtrayDraft["changes"];

const CellChanges = ({ entries, showReferences, openLink, review, openConnection, toggle }: {
  readonly entries?: Entries;
  readonly showReferences: boolean;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly openConnection: number | false;
  readonly toggle: (connectionId: number) => void;
}): React.ReactNode => {
  if (!entries) {
    return <span className="visually-hidden">{labels.noChanges}</span>;
  }
  const items = entries.map(entry => <DraftConnection key={entry.id} entry={entry}
    showReferences={showReferences} openLink={openLink} review={review}
    expanded={openConnection === entry.id} toggle={toggle} />);
  return <ul className="ashtray-changes">{items}</ul>;
};

export { CellChanges };
