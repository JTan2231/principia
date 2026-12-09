import { discussionLabels, labels } from "./labels";
import { AshtrayDraftFooter } from "./ashtray-chat";
import { DraftDiscussionPanel } from "./draft-discussion-panel";
import React from "react";
import type { SidebarResize } from "./sidebar-separator";
import { SidebarSeparator } from "./sidebar-separator";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";

type Panel = "discussion" | "initial" | "log";

const sidebarDimensions = {
  horizontal: { dimension: "height", edge: "top" },
  vertical: { dimension: "width", edge: "left" },
} as const;

const panelLabels = (panel: Panel, chatType: TranscriptProps["workspace"]["conversation"]["chatType"]): {
  readonly action: string;
  readonly title: string;
} => {
  const discussion = discussionLabels(chatType);
  if (panel === "discussion") { return { action: labels.chatLog, title: discussion.title }; }
  return { action: discussion.action, title: labels.chatLog };
};

const useDraftPanel = (
  restorePosition: (busy: boolean) => void, busy: boolean, chatType: TranscriptProps["workspace"]["conversation"]["chatType"],
): {
  readonly panel: Panel;
  readonly panelText: ReturnType<typeof panelLabels>;
  readonly handleSwitchPanel: () => void;
} => {
  const [panel, setPanel] = React.useState<Panel>("initial");
  const handleSwitchPanel = React.useCallback(() => {
    if (panel === "discussion") {
      setPanel("log");
      globalThis.requestAnimationFrame(() => { restorePosition(busy); });
    } else {
      setPanel("discussion");
    }
  }, [busy, panel, restorePosition]);
  return { handleSwitchPanel, panel, panelText: panelLabels(panel, chatType) };
};

const DraftChatSidebar = ({ workspace, openConfirmation, sourceId, resize }: TranscriptProps & {
  readonly sourceId: string;
  readonly resize: SidebarResize;
}): React.ReactNode => {
  const { following, jumpToLatest: handleJumpToLatest, restorePosition } = workspace.viewport;
  const { handleSwitchPanel, panel, panelText } = useDraftPanel(restorePosition, workspace.feeds.chat.busy, workspace.conversation.chatType);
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
      <h2 id={labelId}>{panelText.title}</h2>
      <button type="button" className="text-button" onClick={handleSwitchPanel}>{panelText.action}</button>
    </div>
    <div className="ashtray-sidebar-panel" hidden={discussionOpen}>
      {jump}
      <TranscriptRegion workspace={workspace} openConfirmation={openConfirmation} labelId={labelId} />
      {Boolean(workspace.conversation.ashtrayDraft) && <AshtrayDraftFooter workspace={workspace} />}
    </div>
    {panel !== "initial" && <DraftDiscussionPanel source={workspace} sourceId={sourceId} labelId={labelId} open={discussionOpen} />}
  </aside>;
};

export { DraftChatSidebar };
