import { ActivityRow } from "./conversation-activity";
import type { AppBridge } from "#src/shared/rpc";
import type { AshtrayRevision } from "./snapshots";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const RevisionActivity = ({ revision, copyMessageText }: {
  readonly revision: AshtrayRevision;
  readonly copyMessageText: AppBridge["copyMessageText"];
}): React.ReactNode => {
  let result = "";
  if (revision.phase === "completed") {
    result = "Revised draft saved.";
  } else if (revision.phase === "interrupted") {
    result = "Revision stopped.";
  }
  let statusClass = "visually-hidden";
  if (result) { statusClass = "turn-state"; }
  return <article className="turn" aria-label="Draft revision">
    <h3 className="revision-log-heading">{labels.draftRevision}</h3>
    {revision.activity?.map(message => <ActivityRow key={message.id} message={message} copyMessageText={copyMessageText} />)}
    {hasText(revision.error) && <p className="generation-error" role="alert">{revision.error}</p>}
    <output className={statusClass}>{result}</output>
  </article>;
};

export { RevisionActivity };
