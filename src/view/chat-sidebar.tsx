import { HistoryDialog } from "./history-dialog";
import React from "react";
import { SidebarFooter } from "./sidebar-footer";
import { SidebarHeader } from "./sidebar-header";
import type { SidebarProps } from "./chat-sidebar-types";
import { SidebarSeparator } from "./sidebar-separator";
import { TabList } from "./tab-list";
import { useNavigationSidebarLayout } from "./use-sidebar-layout";

const paneId = "workspace-sidebar";

const ChatSidebar = ({
  bridge, runList, connection, navigation, feeds, sendingThreads, ciAttention, busy, anyGenerating, statusText, accountAction, deleteChat, openGuidelines,
}: SidebarProps): React.ReactNode => {
  const { sidebarOpen, setSidebarOpen } = navigation;
  const handleCloseSidebar = React.useCallback(() => { setSidebarOpen(false); }, [setSidebarOpen]);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const openHistory = React.useCallback(() => { setHistoryOpen(true); }, []);
  const closeHistory = React.useCallback(() => { setHistoryOpen(false); }, []);
  const pane = React.useRef<HTMLElement>(null);
  const resize = useNavigationSidebarLayout();
  const style = React.useMemo(() => ({ width: resize.size }), [resize.size]);

  const asideContent = <aside className="sidebar" data-open={sidebarOpen} id={paneId} aria-label="Sidebar" ref={pane} style={style}>
    <SidebarHeader navigation={navigation} projectId={feeds.projectId} openHistory={openHistory} />
    <TabList bridge={bridge} navigation={navigation} feeds={feeds} runList={runList}
      appState={connection.appState} sendingThreads={sendingThreads} />
    <SidebarFooter connection={connection} openGuidelines={openGuidelines} busy={busy} anyGenerating={anyGenerating}
      statusText={statusText} accountAction={accountAction} />
    <SidebarSeparator edge="right" label="Resize navigation sidebar" pane={pane} paneId={paneId} resize={resize} />
  </aside>;
  return <>
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close sidebar" onClick={handleCloseSidebar} />}
    {asideContent}
    {historyOpen && <HistoryDialog navigation={navigation} feeds={feeds} ciAttention={ciAttention} ready={connection.ready}
      busy={busy} deleteChat={deleteChat} closeHistory={closeHistory} />}
  </>;
};

export { ChatSidebar };
