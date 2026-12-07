import { HistoryFilters } from "./history-filters";
import { HistoryList } from "./history-list";
import React from "react";
import { SidebarFooter } from "./sidebar-footer";
import { SidebarHeader } from "./sidebar-header";
import type { SidebarProps } from "./chat-sidebar-types";
import { SidebarSeparator } from "./sidebar-separator";
import { useNavigationSidebarLayout } from "./use-sidebar-layout";

const paneId = "workspace-sidebar";

const ChatSidebar = ({
  connection, navigation, feeds, ciAttention, busy, anyGenerating, statusText, accountAction, addProjectFolder, deleteChat, openGuidelines,
  openProjectInstructions, openTelete,
}: SidebarProps): React.ReactNode => {
  const { ready } = connection;
  const { newChat, sidebarOpen, setSidebarOpen, showSurface, surface } = navigation;
  const handleCloseSidebar = React.useCallback(() => { setSidebarOpen(false); }, [setSidebarOpen]);
  const pane = React.useRef<HTMLElement>(null);
  const resize = useNavigationSidebarLayout();
  const style = React.useMemo(() => ({ width: resize.size }), [resize.size]);

  const [collapsedProjects, setCollapsedProjects] = React.useState<ReadonlySet<string>>(() => new Set());
  const toggleProject = React.useCallback((projectId: string) => {
    setCollapsedProjects(previous => {
      const next = new Set(previous);
      if (!next.delete(projectId)) { next.add(projectId); }
      return next;
    });
  }, []);
  const asideContent = <aside className="sidebar" data-open={sidebarOpen} id={paneId} aria-label="Sidebar" ref={pane} style={style}>
    <SidebarHeader newChat={newChat} showSurface={showSurface} surface={surface} />

    {surface === "chat" && <>
      <HistoryFilters feeds={feeds} />

      <HistoryList navigation={navigation} feeds={feeds} ciAttention={ciAttention}
        busy={busy} ready={ready} addProjectFolder={addProjectFolder} deleteChat={deleteChat} openTelete={openTelete}
        collapsedProjects={collapsedProjects} toggleProject={toggleProject} openProjectInstructions={openProjectInstructions} />

      <SidebarFooter connection={connection} openGuidelines={openGuidelines} busy={busy} anyGenerating={anyGenerating} statusText={statusText} accountAction={accountAction} />
    </>}
    <SidebarSeparator edge="right" label="Resize navigation sidebar" pane={pane} paneId={paneId} resize={resize} />
  </aside>;
  return <>
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close sidebar" onClick={handleCloseSidebar} />}
    {asideContent}
  </>;
};

export { ChatSidebar };
