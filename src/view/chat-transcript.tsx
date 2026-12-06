import { AshtrayDraftFooter } from "./ashtray-chat";
import React from "react";
import { TranscriptContent } from "./transcript-content";
import type { TranscriptProps } from "./chat-transcript-types";
import { labels } from "./labels";

const ChatTranscript = ({ workspace, openConfirmation }: TranscriptProps): React.ReactNode => {
  const { ashtrayDraft, isTranscript } = workspace.conversation;
  const { transcript, following, updateFollowing, jumpToLatest, restorePosition } = workspace.viewport;
  const settleImageLayout = React.useCallback(() => { restorePosition(workspace.feeds.chat.busy); }, [restorePosition, workspace.feeds.chat.busy]);
  if (!isTranscript && !ashtrayDraft) { return false; }
  const ashtrayLogHeading = ashtrayDraft && <div className="ashtray-log-heading">
    <h2 id="ashtray-log-title">{labels.chatLog}</h2>
    {!following && <button className="text-button" type="button" onClick={jumpToLatest}>{labels.jumpToLatest}</button>}
  </div>;
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll the chat log when the region has focus.
  const region = <section className="transcript" ref={transcript} aria-labelledby="ashtray-log-title" tabIndex={0} onScroll={updateFollowing} onLoadCapture={settleImageLayout}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </section>;
  if (!ashtrayDraft) { return <div className="chat-log"><div className="transcript" ref={transcript} aria-label="Chat messages" onScroll={updateFollowing} onLoadCapture={settleImageLayout}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </div></div>; }
  return <div className="ashtray-chat-sidebar">
    {ashtrayLogHeading}
    {region}
    <AshtrayDraftFooter workspace={workspace} />
  </div>;
};

export { ChatTranscript };
