import type React from "react";
import { RevisionActivity } from "./revision-activity";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptTurn } from "./transcript-turn";
import { hasText } from "#src/shared/text";

const missingTurnIndex = -1;
const revisionPosition = (turns: TranscriptProps["workspace"]["conversation"]["turns"], ids?: readonly string[]): number => {
  const revisionBefore = turns.findIndex(turn => turn.messages.some(message =>
    Boolean(hasText(message.clientId) && ids?.includes(message.clientId))));
  if (revisionBefore === missingTurnIndex) { return turns.length; }
  return revisionBefore;
};

const TranscriptTurns = ({ workspace, openConfirmation }: TranscriptProps): React.ReactNode => {
  const { turns, ashtrayDraft, review } = workspace.conversation;
  const { ashtray } = workspace.feeds;
  const entries = turns.map(turn =>
    <TranscriptTurn key={turn.id} turn={turn} workspace={workspace} openConfirmation={openConfirmation} />);
  const displayedRevision = review.controls.revision;
  if (ashtrayDraft && displayedRevision) {
    const position = revisionPosition(turns, ashtray?.implementationClientIds);
    entries.splice(position, 0,
      <RevisionActivity key={`revision:${displayedRevision.revisionId ?? displayedRevision.draftName}`}
        revision={displayedRevision} copyMessageText={workspace.bridge.copyMessageText} />);
  }
  return entries;
};

export { TranscriptTurns };
