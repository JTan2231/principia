import { ActivityStatus } from "./activity-status";
import { AshtrayDraftFooter } from "./ashtray-chat";
import { GenerationNotices } from "./generation-notices";
import type React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptTurns } from "./transcript-turns";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const keyboardFocusOrder = 0;

const ChatTranscript = ({ workspace, openConfirmation }: TranscriptProps) : React.ReactNode  => {
  const { ashtrayDraft, isTranscript, turns, activityLabel } = workspace.conversation;
const { selected } = workspace.navigation;
const { ready } = workspace.connection;
const { chat, chatCursor, live } = workspace.feeds;
const { transcript, following, updateFollowing, jumpToLatest, rememberPosition } = workspace.viewport;
const { busy } = chat;

  const loadOlder = () : void => {
    if (hasText(chatCursor) && !busy && rememberPosition()) {void chat.load(chatCursor);}
  };

  if (!isTranscript && !ashtrayDraft) {return null;}
  let logClass = "chat-log";
if (ashtrayDraft) { logClass = "ashtray-chat-sidebar"; }
return <div className={logClass}>
    {ashtrayDraft && <div className="ashtray-log-heading">
      <h2 id="ashtray-log-title">{labels.chatLog}</h2>
      {!following && <button className="text-button" type="button" onClick={jumpToLatest}>{labels.jumpToLatest}</button>}
    </div>}
    <div className="transcript" ref={transcript}
      role={ashtrayDraft ? "region" : undefined} aria-labelledby={ashtrayDraft ? "ashtray-log-title" : undefined}
      aria-label={ashtrayDraft ? undefined : "Chat messages"} tabIndex={ashtrayDraft ? keyboardFocusOrder : undefined} onScroll={updateFollowing}>
      <div className="transcript-content">
        {hasText(chatCursor) && <button className="earlier-button text-button" type="button" onClick={loadOlder} disabled={chat.busy || !ready}>
          {chat.busy ? "Loading earlier messages…" : "Load earlier messages"}
        </button>}
        {chat.busy && (turns.length === 0) && <output className="transcript-state">{labels.loadingConversation}</output>}
        {hasText(chat.error) && !live && <div className="transcript-state" role="alert">
          <p>{chat.error}</p>
          <button className="text-button" type="button" onClick={() => { void chat.load(); }}>{labels.retry}</button>
        </div>}
        {!chat.busy && !hasText(chat.error) && selected && (turns.length === 0) && <p className="transcript-state">
          {selected.archived || ashtrayDraft ? "There are no messages in this chat." : "Send a message to continue this chat."}
        </p>}
        <TranscriptTurns workspace={workspace} openConfirmation={openConfirmation} />
        <GenerationNotices workspace={workspace} />
        <ActivityStatus label={activityLabel} />
      </div>
    </div>
    <AshtrayDraftFooter workspace={workspace} />
  </div>;
};

export { ChatTranscript };
