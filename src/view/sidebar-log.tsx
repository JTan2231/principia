import { AshtrayDraftFooter } from "./ashtray-chat";
import type React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";
import { labels } from "./labels";

const SidebarLog = ({ workspace, openConfirmation, discussionOpen, labelId }: TranscriptProps & {
  readonly discussionOpen: boolean;
  readonly labelId: string;
}): React.ReactNode => {
  const { following, jumpToLatest: handleJumpToLatest } = workspace.viewport;
  const jump = !following && <div className="ashtray-log-actions">
    <button className="text-button" type="button" onClick={handleJumpToLatest}>{labels.jumpToLatest}</button>
  </div>;
  return <div className="ashtray-sidebar-panel" hidden={discussionOpen}>
    {jump}
    <TranscriptRegion hidden={discussionOpen} workspace={workspace} openConfirmation={openConfirmation} labelId={labelId} />
    {Boolean(workspace.conversation.ashtrayDraft) && <AshtrayDraftFooter workspace={workspace} />}
  </div>;
};

export { SidebarLog };
