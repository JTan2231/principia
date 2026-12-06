import type { AshtrayDraft } from "./snapshots";
import { Markdown } from "./markdown";
import React from "react";
import { labels } from "./labels";

type Entries = AshtrayDraft["changes"];
const CellChanges = ({ entries, openLink }: { readonly entries?: Entries; readonly openLink: (url: string) => void; }): React.ReactNode => {
  if (!entries) {
    return <span className="visually-hidden">{labels.noChanges}</span>;
  }
  const items = entries.map(entry => {
    const references = entry.references !== "" && <dl className="ashtray-references">
      <dt>{labels.references}</dt><dd><Markdown text={entry.references} openLink={openLink} lineBreaks /></dd>
    </dl>;
    return <li key={entry.id}>
      <div className="ashtray-change-id">{labels.cellPrefix}{entry.id}</div>
      <Markdown text={entry.text} openLink={openLink} />
      {references}
    </li>;
  });
  return <ul className="ashtray-changes">{items}</ul>;
};

export { CellChanges };
