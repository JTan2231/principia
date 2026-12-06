import { AshtrayDraftFooter } from "./ashtray-chat";
import React from "react";
import { TranscriptContent } from "./transcript-content";
import type { TranscriptProps } from "./chat-transcript-types";
import { labels } from "./labels";

const ChatTranscript = ({ workspace, openConfirmation }: TranscriptProps): React.ReactNode => {
  const { ashtrayDraft, isTranscript } = workspace.conversation;
  const { transcript, following, updateFollowing, jumpToLatest } = workspace.viewport;
  if (!isTranscript && !ashtrayDraft) { return false; }
  const ashtrayLogHeading = ashtrayDraft && <div className="ashtray-log-heading">
    <h2 id="ashtray-log-title">{labels.chatLog}</h2>
    {!following && <button className="text-button" type="button" onClick={jumpToLatest}>{labels.jumpToLatest}</button>}
  </div>;
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll the chat log when the region has focus.
  const region = <section className="transcript" ref={transcript} aria-labelledby="ashtray-log-title" tabIndex={0} onScroll={updateFollowing}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </section>;
  const log = <div className="transcript" ref={transcript} aria-label="Chat messages" onScroll={updateFollowing}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </div>;
  if (!ashtrayDraft) { return <div className="chat-log">{log}</div>; }
  return <div className="ashtray-chat-sidebar">
    {ashtrayLogHeading}
    {region}
    <AshtrayDraftFooter workspace={workspace} />
  </div>;
};

export { ChatTranscript };
