import { discussionLabels, labels } from "./labels";
import type { AppBridge } from "#src/shared/rpc";
import { DraftDiscussionPanel } from "./draft-discussion-panel";
import React from "react";
import { SidebarLog } from "./sidebar-log";
import type { SidebarResize } from "./sidebar-separator";
import { SidebarSeparator } from "./sidebar-separator";
import type { TranscriptProps } from "./chat-transcript-types";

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
  source?: TranscriptProps,
): {
  readonly panel: Panel;
  readonly panelText: ReturnType<typeof panelLabels>;
  readonly handleSwitchPanel: () => void;
} => {
  const [panel, setPanel] = React.useState<Panel>("initial");
  const handleSwitchPanel = React.useCallback(() => {
    if (panel === "discussion") {
      setPanel("log");
      globalThis.requestAnimationFrame(() => { source?.workspace.viewport.restorePosition(source.workspace.feeds.chat.busy); });
    } else {
      setPanel("discussion");
    }
  }, [panel, source]);
  return { handleSwitchPanel, panel, panelText: panelLabels(panel, source?.workspace.conversation.chatType ?? "ashtray") };
};

type SidebarSource = TranscriptProps & { readonly resize: SidebarResize; };

const DraftChatSidebar = ({ bridge, source, sourceId }: {
  readonly bridge: AppBridge;
  readonly source?: SidebarSource;
  readonly sourceId: string;
}): React.ReactNode => {
  const { handleSwitchPanel, panel, panelText } = useDraftPanel(source);
  const labelId = React.useId();
  const paneId = React.useId();
  const pane = React.useRef<HTMLElement>(null);
  const resize = source?.resize;
  const { dimension, edge } = sidebarDimensions[resize?.orientation ?? "vertical"];
  const style = React.useMemo(() => ({ [dimension]: resize?.size }), [dimension, resize?.size]);
  if (!source && panel === "initial") { return false; }
  return <aside className="ashtray-chat-sidebar" aria-labelledby={labelId} id={paneId} ref={pane} style={style}>
    {resize && <SidebarSeparator edge={edge} label="Resize chat sidebar" pane={pane} paneId={paneId} resize={resize} />}
    <div className="ashtray-log-heading">
      <h2 id={labelId}>{panelText.title}</h2>
      <button type="button" className="text-button" onClick={handleSwitchPanel}>{panelText.action}</button>
    </div>
    {source && <SidebarLog workspace={source.workspace} openConfirmation={source.openConfirmation} discussionOpen={panel === "discussion"} labelId={labelId} />}
    {panel !== "initial" && <DraftDiscussionPanel bridge={bridge} sourceId={sourceId} labelId={labelId}
      chatType={source?.workspace.conversation.chatType ?? "ashtray"} projectId={source?.workspace.feeds.projectId} open={panel === "discussion" && Boolean(source)} />}
  </aside>;
};

export { DraftChatSidebar };
