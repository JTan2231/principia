import type { ChatWorkspace } from "./use-chat-workspace";
import { ComposerForm } from "./composer-form";
import { DraftDiscussionControls } from "./draft-discussion-controls";
import React from "react";
import { TranscriptRegion } from "./transcript-region";
import { WorkspaceNotices } from "./workspace-notices";
import { labels } from "./labels";
import { useChatWorkspace } from "./use-chat-workspace";

const DraftDiscussionPanel = ({ source, sourceId, labelId, open }: {
  readonly source: ChatWorkspace;
  readonly sourceId: string;
  readonly labelId: string;
  readonly open: boolean;
}): React.ReactNode => {
  const visible = open && source.navigation.surface === "chat";
  const discussion = useChatWorkspace(source.bridge, { discussionSourceId: sourceId, visible });
  const { composer, following, jumpToLatest: handleJumpToLatest } = discussion.viewport;
  const { canCompose } = discussion.conversation;
  const observationDiscussion = source.conversation.chatType === "ashtray-observation";
  const focused = React.useRef(false);
  React.useEffect(() => {
    if (visible && canCompose && !focused.current) {
      focused.current = true;
      composer.current?.focus();
    }
  }, [canCompose, composer, visible]);
  const jump = !following && <button type="button" className="text-button" onClick={handleJumpToLatest}>{labels.jumpToLatest}</button>;
  return <div className="ashtray-sidebar-panel" hidden={!open}>
    <DraftDiscussionControls source={source} sourceId={sourceId} discussion={discussion} />
    <WorkspaceNotices workspace={discussion} />
    <TranscriptRegion workspace={discussion} labelId={labelId} />
    <div className="draft-discussion-composer">
      {discussion.connection.ready && !discussion.connection.signedIn && <p>{labels.signedOutNotice}</p>}
      {jump}
      <ComposerForm workspace={discussion} observationDiscussion={observationDiscussion} />
    </div>
  </div>;
};

export { DraftDiscussionPanel };
