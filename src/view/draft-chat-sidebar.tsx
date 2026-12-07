import { AshtrayDraftFooter } from "./ashtray-chat";
import { DraftDiscussionPanel } from "./draft-discussion-panel";
import React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";
import { labels } from "./labels";

const logPanel = { action: labels.discussDraft, title: labels.chatLog };
const panels = {
  discussion: { action: labels.chatLog, title: labels.draftDiscussion },
  initial: logPanel,
  log: logPanel,
};

const DraftChatSidebar = ({ workspace, openConfirmation, sourceId }: TranscriptProps & {
  readonly sourceId: string;
}): React.ReactNode => {
  const [panel, setPanel] = React.useState<keyof typeof panels>("initial");
  const { following, jumpToLatest: handleJumpToLatest, restorePosition } = workspace.viewport;
  const { busy } = workspace.feeds.chat;
  const labelId = React.useId();
  const discussionOpen = panel === "discussion";
  const handleSwitchPanel = React.useCallback(() => {
    if (discussionOpen) {
      setPanel("log");
      globalThis.requestAnimationFrame(() => { restorePosition(busy); });
    } else {
      setPanel("discussion");
    }
  }, [busy, discussionOpen, restorePosition]);
  const jump = !following && <div className="ashtray-log-actions">
    <button className="text-button" type="button" onClick={handleJumpToLatest}>{labels.jumpToLatest}</button>
  </div>;
  return <aside className="ashtray-chat-sidebar" aria-labelledby={labelId}>
    <div className="ashtray-log-heading">
      <h2 id={labelId}>{panels[panel].title}</h2>
      <button type="button" className="text-button" onClick={handleSwitchPanel}>{panels[panel].action}</button>
    </div>
    <div className="ashtray-sidebar-panel" hidden={discussionOpen}>
      {jump}
      <TranscriptRegion workspace={workspace} openConfirmation={openConfirmation} labelId={labelId} />
      <AshtrayDraftFooter workspace={workspace} />
    </div>
    {panel !== "initial" && <DraftDiscussionPanel source={workspace} sourceId={sourceId} labelId={labelId} open={discussionOpen} />}
  </aside>;
};

export { DraftChatSidebar };
