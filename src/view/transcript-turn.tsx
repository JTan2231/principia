import { ActivityGroup } from "./activity-group";
import type { ChatTurn } from "./snapshots";
import { OriginLabel } from "#devices/view";
import type React from "react";
import { TranscriptMessage } from "./transcript-message";
import type { TranscriptProps } from "./chat-transcript-types";
import { groupActivity } from "./conversation";
import { labels } from "./labels";

const TranscriptTurn = ({ turn, workspace, openConfirmation }: TranscriptProps & { readonly turn: ChatTurn }): React.ReactNode => {
  const { isAshtray, generating, canCompose } = workspace.conversation;
  const { selected } = workspace.navigation;
  const { activeChat } = workspace.feeds;

  const canChangeTurn = !isAshtray && Boolean(selected) && Boolean(activeChat) && !activeChat?.draftDiscussion && workspace.connection.ready &&
    !generating && !workspace.actions.busy && turn.status !== "inProgress" && turn.id !== "starting";
  const revertible = canChangeTurn && activeChat?.historyMode === "paginated";
  const editable = canChangeTurn && canCompose;
  const hasResponse = turn.messages.some(message => message.kind === "assistant" || (message.kind === "activity" && (message.images?.length ?? 0) > 0));
  const messages = groupActivity(turn.messages).map(entry => {
    if (entry.kind === "activityGroup") {
      return <ActivityGroup key={entry.id} group={entry} copyMessageText={workspace.bridge.copyMessageText} />;
    }
    return <TranscriptMessage key={entry.id} message={entry} workspace={workspace} openConfirmation={openConfirmation}
      editable={editable} revertible={revertible} hasResponse={hasResponse} turnId={turn.id} />;
  });
  return <article data-turn-id={turn.id} className="turn" aria-label="Conversation turn">
    <OriginLabel id={turn.requesterId} />
    {messages}
    {turn.status === "interrupted" && <p className="turn-state">{labels.responseStopped}</p>}
    {turn.status === "failed" && <p className="turn-state">{labels.responseIncomplete}</p>}
  </article>;
};

export { TranscriptTurn };
