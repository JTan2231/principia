import { ActivityGroup } from "./activity-group";
import { ActivityRow } from "./conversation-activity";
import type { AppBridge } from "#src/shared/rpc";
import type { AshtrayRevision } from "./snapshots";
import type React from "react";
import { groupActivity } from "./conversation";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const resultMessage = (revision: AshtrayRevision): string => {
  let outcome = revision.phase;
  if (revision.phase === "archived") { ({ outcome } = revision); }
  if (outcome === "completed") { return "Revised draft saved."; }
  if (outcome === "interrupted") { return "Revision stopped."; }
  return "";
};

const RevisionActivity = ({ revision, copyMessageText }: {
  readonly revision: AshtrayRevision;
  readonly copyMessageText: AppBridge["copyMessageText"];
}): React.ReactNode => {
  const result = resultMessage(revision);
  let statusClass = "visually-hidden";
  if (result) { statusClass = "turn-state"; }
  const messages = groupActivity(revision.activity).map(entry => {
    if (entry.kind === "activityGroup") {
      return <ActivityGroup key={entry.id} group={entry} copyMessageText={copyMessageText} />;
    }
    return <ActivityRow key={entry.id} message={entry} copyMessageText={copyMessageText} />;
  });
  return <article data-turn-id={revision.revisionId} className="turn" aria-label="Draft revision">
    <h3 className="revision-log-heading">{labels.draftRevision}</h3>
    {messages}
    {"error" in revision && hasText(revision.error) && <p className="generation-error" role="alert">{revision.error}</p>}
    <output className={statusClass}>{result}</output>
  </article>;
};

export { RevisionActivity };
