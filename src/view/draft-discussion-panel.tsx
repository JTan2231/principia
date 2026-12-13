import type { ChatWorkspace } from "./use-chat-workspace";
import { ComposerForm } from "./composer-form";
import { DraftDiscussionControls } from "./draft-discussion-controls";
import React from "react";
import { TranscriptRegion } from "./transcript-region";
import { WorkspaceNotices } from "./workspace-notices";
import { labels } from "./labels";
import { useChatWorkspace } from "./use-chat-workspace";

const DraftDiscussionPanel = ({ bridge, chatType, projectId, sourceId, labelId, open }: {
  readonly bridge: ChatWorkspace["bridge"];
  readonly chatType: ChatWorkspace["conversation"]["chatType"];
  readonly projectId?: string | null;
  readonly sourceId: string;
  readonly labelId: string;
  readonly open: boolean;
}): React.ReactNode => {
  const discussion = useChatWorkspace(bridge, { discussionSourceId: sourceId, visible: open });
  const { composer, following, jumpToLatest: handleJumpToLatest } = discussion.viewport;
  const { canCompose } = discussion.conversation;
  const observationDiscussion = chatType === "ashtray-observation";
  const focused = React.useRef(false);
  React.useEffect(() => {
    if (open && canCompose && !focused.current) {
      focused.current = true;
      composer.current?.focus({ preventScroll: true });
    }
  }, [canCompose, composer, open]);
  const jump = !following && <button type="button" className="text-button" onClick={handleJumpToLatest}>{labels.jumpToLatest}</button>;
  return <div className="ashtray-sidebar-panel" hidden={!open}>
    <DraftDiscussionControls chatType={chatType} projectId={projectId} sourceId={sourceId} discussion={discussion} />
    <WorkspaceNotices workspace={discussion} />
    <TranscriptRegion workspace={discussion} labelId={labelId} />
    <div className="draft-discussion-composer">
      {discussion.connection.ready && !discussion.connection.signedIn && <p>{labels.signedOutNotice}</p>}
      {jump}
      <ComposerForm key={discussion.navigation.activeTabId} workspace={discussion} observationDiscussion={observationDiscussion} />
    </div>
  </div>;
};

export { DraftDiscussionPanel };
