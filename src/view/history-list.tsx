import { ChatLinks } from "./chat-links";
import type { HistoryProps } from "./chat-sidebar-types";
import { ProjectHistory } from "./project-history";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const emptyHistoryMessage = (historyType: string, cursor?: string | null): string => {
  if (hasText(cursor)) { return "No matches in loaded chats"; }
  if (historyType === "all") { return "No saved chats"; }
  return "No chats match the filters";
};

const HistoryList = ({ navigation, feeds, ciAttention, ready, busy, addProjectFolder, deleteChat, openTelete,
  collapsedProjects, toggleProject, openProjectInstructions }: HistoryProps): React.ReactNode => {
  const { history, historyCursor, historyType, hasVisibleChats, listedChats, otherChats } = feeds;
  const loadMore = React.useCallback(() => { if (hasText(historyCursor)) { void history.load(historyCursor); } }, [history, historyCursor]);

  const retryHistory = React.useCallback(() => { void history.load(); }, [history]);

  const sidebarNote = hasText(history.error) && <div className="sidebar-note" role="alert">
    <p>{history.error}</p>
    <button type="button" className="text-button" onClick={retryHistory}>{labels.retry}</button>
  </div>;
  let loadLabel = "Load more chats";
  if (history.busy) { loadLabel = "Loading…"; }
  return <div className="history-list" aria-busy={history.busy}>
    <ProjectHistory navigation={navigation} feeds={feeds} ciAttention={ciAttention}
      ready={ready} busy={busy} addProjectFolder={addProjectFolder} deleteChat={deleteChat} openTelete={openTelete}
      collapsedProjects={collapsedProjects} toggleProject={toggleProject} openProjectInstructions={openProjectInstructions} />
    <ChatLinks items={otherChats} navigation={navigation} ciAttention={ciAttention}
      listedChats={listedChats} deleteChat={deleteChat} deleteDisabled={!ready || busy} />
    {history.busy && !hasVisibleChats && <output className="sidebar-note loading-chats">{labels.loadingChats}</output>}
    {ready && !history.busy && !hasText(history.error) && !hasVisibleChats && <p className="sidebar-note">{emptyHistoryMessage(historyType, historyCursor)}</p>}
    {sidebarNote}
    {hasText(historyCursor) && <button className="load-history text-button" type="button" disabled={history.busy || !ready}
      onClick={loadMore}>{loadLabel}</button>}
  </div>;
};

export { HistoryList };
