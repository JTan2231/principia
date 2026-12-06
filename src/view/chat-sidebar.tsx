import { HistoryFilters } from "./history-filters";
import { HistoryList } from "./history-list";
import React from "react";
import { SidebarFooter } from "./sidebar-footer";
import { SidebarHeader } from "./sidebar-header";
import type { SidebarProps } from "./chat-sidebar-types";

const ChatSidebar = ({
  connection, navigation, feeds, ciAttention, busy, anyGenerating, statusText, accountAction, addProjectFolder, openGuidelines,
  openTelete,
}: SidebarProps): React.ReactNode => {
  const { ready } = connection;
  const { newChat, sidebarOpen, setSidebarOpen } = navigation;
  const handleCloseHistory = React.useCallback(() => { setSidebarOpen(false); }, [setSidebarOpen]);

  const [collapsedProjects, setCollapsedProjects] = React.useState<ReadonlySet<string>>(() => new Set());
  const toggleProject = React.useCallback((projectId: string) => {
    setCollapsedProjects(previous => {
      const next = new Set(previous);
      if (!next.delete(projectId)) { next.add(projectId); }
      return next;
    });
  }, []);
  let sidebarState = "";
  if (sidebarOpen) { sidebarState = " sidebar-open"; }
  const asideContent = <aside className={`sidebar${sidebarState}`} aria-label="Chat history">
    <SidebarHeader newChat={newChat} />

    <HistoryFilters feeds={feeds} />

    <HistoryList navigation={navigation} feeds={feeds} ciAttention={ciAttention}
      busy={busy} ready={ready} addProjectFolder={addProjectFolder} openTelete={openTelete}
      collapsedProjects={collapsedProjects} toggleProject={toggleProject} />

    <SidebarFooter connection={connection} openGuidelines={openGuidelines} busy={busy} anyGenerating={anyGenerating} statusText={statusText} accountAction={accountAction} />
  </aside>;
  return <>
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close history" onClick={handleCloseHistory} />}
    {asideContent}
  </>;
};

export { ChatSidebar };
