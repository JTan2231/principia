import type React from "react";
import { RevisionActivity } from "./revision-activity";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptTurn } from "./transcript-turn";
import { hasText } from "#src/shared/text";

const insertOnly = 0;

const missingIndex = -1;

const TranscriptTurns = ({ workspace, openConfirmation }: TranscriptProps) : React.ReactNode  => {
  const { turns, ashtrayDraft, review } = workspace.conversation;
const { ashtray } = workspace.feeds;
const entries = turns.map(turn =>
    <TranscriptTurn key={turn.id} turn={turn} workspace={workspace} openConfirmation={openConfirmation} />);
const displayedRevision = review.controls.revision;
  if (ashtrayDraft && displayedRevision) {
    const revisionBefore = turns.findIndex(turn => turn.messages.some(message =>
      Boolean(hasText(message.clientId) && ashtray?.implementationClientIds?.includes(message.clientId))));
    entries.splice(revisionBefore === missingIndex ? entries.length : revisionBefore, insertOnly,
      <RevisionActivity key={`revision:${displayedRevision.revisionId ?? displayedRevision.draftName}`} revision={displayedRevision} />);
  }
  return entries;
};

export { TranscriptTurns };
