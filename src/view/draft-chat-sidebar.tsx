import { AshtrayDraftFooter } from "./ashtray-chat";
import { DraftDiscussionPanel } from "./draft-discussion-panel";
import React from "react";
import type { SidebarResize } from "./sidebar-separator";
import { SidebarSeparator } from "./sidebar-separator";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";
import { labels } from "./labels";

const logPanel = { action: labels.discussDraft, title: labels.chatLog };
const panels = {
  discussion: { action: labels.chatLog, title: labels.draftDiscussion },
  initial: logPanel,
  log: logPanel,
};

const sidebarDimensions = {
  horizontal: { dimension: "height", edge: "top" },
  vertical: { dimension: "width", edge: "left" },
} as const;

const useDraftPanel = (restorePosition: (busy: boolean) => void, busy: boolean): {
  readonly panel: keyof typeof panels;
  readonly handleSwitchPanel: () => void;
} => {
  const [panel, setPanel] = React.useState<keyof typeof panels>("initial");
  const handleSwitchPanel = React.useCallback(() => {
    if (panel === "discussion") {
      setPanel("log");
      globalThis.requestAnimationFrame(() => { restorePosition(busy); });
    } else {
      setPanel("discussion");
    }
  }, [busy, panel, restorePosition]);
  return { handleSwitchPanel, panel };
};

const DraftChatSidebar = ({ workspace, openConfirmation, sourceId, resize }: TranscriptProps & {
  readonly sourceId: string;
  readonly resize: SidebarResize;
}): React.ReactNode => {
  const { following, jumpToLatest: handleJumpToLatest, restorePosition } = workspace.viewport;
  const { handleSwitchPanel, panel } = useDraftPanel(restorePosition, workspace.feeds.chat.busy);
  const labelId = React.useId();
  const paneId = React.useId();
  const pane = React.useRef<HTMLElement>(null);
  const { dimension, edge } = sidebarDimensions[resize.orientation];
  const style = React.useMemo(() => ({ [dimension]: resize.size }), [dimension, resize.size]);
  const discussionOpen = panel === "discussion";
  const jump = !following && <div className="ashtray-log-actions">
    <button className="text-button" type="button" onClick={handleJumpToLatest}>{labels.jumpToLatest}</button>
  </div>;
  return <aside className="ashtray-chat-sidebar" aria-labelledby={labelId} id={paneId} ref={pane} style={style}>
    <SidebarSeparator edge={edge} label="Resize chat sidebar" pane={pane} paneId={paneId} resize={resize} />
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
