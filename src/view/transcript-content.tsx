import { ActivityStatus } from "./activity-status";
import { GenerationNotices } from "./generation-notices";
import React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptTurns } from "./transcript-turns";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const TranscriptContent = ({ workspace, openConfirmation }: TranscriptProps): React.ReactNode => {
  const {
    conversation: { hasSavedAshtray, turns, activityGrouped, activityLabel },
    navigation: { selected },
    connection: { ready },
    feeds: { chat, chatCursor, live },
    viewport: { rememberPosition },
  } = workspace;
  const retryHistory = React.useCallback(() => {
    void chat.load();
  }, [chat]);

  const loadOlder = React.useCallback(() => {
    if (hasText(chatCursor) && !chat.busy && rememberPosition()) {
      void chat.load(chatCursor);
    }
  }, [chat, chatCursor, rememberPosition]);

  const transcriptState = hasText(chat.error) && !live && (
    <div className="transcript-state" role="alert">
      <p>{chat.error}</p>
      <button className="text-button" type="button" onClick={retryHistory}>
        {labels.retry}
      </button>
    </div>
  );
  let emptyHint = "Send a message to continue this chat.";
  if (hasSavedAshtray) {
    emptyHint = "There are no messages in this chat.";
  }
  return (
    <div className="transcript-content">
      {hasText(chatCursor) && (
        <button className="earlier-button text-button" type="button" onClick={loadOlder} disabled={chat.busy || !ready}>
          {chat.busy && "Loading earlier messages…"}
          {!chat.busy && "Load earlier messages"}
        </button>
      )}
      {chat.busy && turns.length === 0 && <output className="transcript-state">{labels.loadingConversation}</output>}
      {transcriptState}
      {!chat.busy && !hasText(chat.error) && selected && turns.length === 0 && (
        <p className="transcript-state">{emptyHint}</p>
      )}
      <TranscriptTurns workspace={workspace} openConfirmation={openConfirmation} />
      <GenerationNotices workspace={workspace} />
      <ActivityStatus label={activityLabel} announcementOnly={activityGrouped} />
    </div>
  );
};

export { TranscriptContent };
