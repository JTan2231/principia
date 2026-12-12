import type { AshtrayDraft } from "./snapshots";
import { DraftConnection } from "./draft-connection";
import type { DraftReview } from "./ashtray-review";
import type React from "react";
import { labels } from "./labels";
import { useConnectionComment } from "./use-connection-comment";

const arrow = "→";
const headings = { addition: "Add", modification: "Modify", removal: "Delete" } as const;

interface SlideContentProps {
  readonly systems: readonly string[];
  readonly entries: AshtrayDraft["changes"];
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly showReferences: boolean;
}

const DraftSlideContent = ({ systems, entries, openLink, review, showReferences }: SlideContentProps): React.ReactNode => {
  const { openConnection, toggle } = useConnectionComment();
  if (entries.length === 0) {
    if (systems.length === 0) { return <p className="ashtray-empty">{labels.noSystemsInThisDraft}</p>; }
    return <p className="ashtray-empty">{labels.noChanges}</p>;
  }
  const [from, to] = entries[0].pair;
  const changes = entries.map(entry => <section key={entry.id} className="draft-slide-change">
    <h3>{headings[entry.kind]}</h3>
    <ul className="ashtray-changes">
      <DraftConnection entry={entry} showReferences={showReferences} openLink={openLink}
        review={review} expanded={openConnection === entry.id} toggle={toggle} />
    </ul>
  </section>);
  return <article className="draft-slide">
    <h2>{from} <span>{arrow}</span> {to}</h2>
    {changes}
  </article>;
};

export { DraftSlideContent };
