import { useCallback, useState } from "react";
import type { ChatSummary } from "../shared/rpc";
import { ChatTitle } from "./ChatTitle";
import { displayName } from "./conversation";
import { Icon } from "./Icon";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type SidebarProps = {
  connection: Pick<ReturnType<typeof useWorkspaceConnection>, "appState" | "online" | "ready">;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    "newChat" | "openChat" | "selectedId" | "sidebarOpen" | "setSidebarOpen">;
  feeds: Pick<ReturnType<typeof useChatFeeds>,
    "folders" | "history" | "historyCursor" | "otherChats" | "projectChats" | "projectId" | "projects" |
    "historyType" | "setHistoryType" | "draftApproval" | "setDraftApproval" | "hasVisibleChats">;
  ciAttention: ReadonlySet<string>;
  busy: boolean;
  anyGenerating: boolean;
  statusText: string;
  accountAction: () => void;
  addProjectFolder: () => void;
  openGuidelines: () => void;
  openTelete: (projectId: string) => void;
};

type HistoryProps = Pick<SidebarProps, "navigation" | "feeds" | "ciAttention" | "busy" | "addProjectFolder" | "openTelete"> & {
  ready: boolean;
  collapsedProjects: ReadonlySet<string>;
  toggleProject: (projectId: string) => void;
};

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const noChats: readonly ChatSummary[] = [];
const historyTypeOptions = [
  { value: "all", label: "All" },
  { value: "chat", label: "Chat" },
  { value: "ashtray", label: "Ashtray draft" },
] as const;
const draftApprovalOptions = [
  { value: "all", label: "All" },
  { value: "approved", label: "Approved" },
  { value: "unapproved", label: "Unapproved" },
] as const;

function ChatLinks({ items, navigation, ciAttention }: {
  items: readonly ChatSummary[];
  navigation: SidebarProps["navigation"];
  ciAttention: ReadonlySet<string>;
}) {
  if (items.length === 0) return null;
  const { openChat, selectedId } = navigation;
  return <ul>
    {items.map(item => {
      const title = displayName(item);
      const date = item.updatedAt > 0 ? new Date(item.updatedAt * 1000) : null;
      const validDate = date && Number.isFinite(date.getTime()) ? date : null;
      return <li key={item.id}>
        <button type="button" aria-current={item.id === selectedId ? "true" : undefined}
          className="chat-link" title={title}
          onClick={() => openChat({ id: item.id, summary: item })}>
          <Icon name={item.type === "ashtray" ? "matrix" : "message"} size={17} />
          <span className="chat-link-title"><ChatTitle chat={item} /></span>
          {ciAttention.has(item.id) && <span className="chat-ci-attention ci-attention" title="CI needs attention">
            <Icon name="alert" size={14} />
            <span className="visually-hidden">CI needs attention</span>
          </span>}
          {validDate && <time dateTime={validDate.toISOString()} title={fullDate.format(validDate)}>
            {shortDate.format(validDate)}
          </time>}
        </button>
      </li>;
    })}
  </ul>;
}

function ProjectHistory({ navigation, feeds, ciAttention, ready, busy, addProjectFolder, openTelete,
  collapsedProjects, toggleProject }: HistoryProps) {
  const { folders, projectChats, projectId, projects } = feeds;
  return <section className="projects" aria-labelledby="projects-heading" aria-busy={projects.busy}>
    <div className="projects-heading">
      <h2 id="projects-heading">Projects</h2>
      <button type="button" className="project-add text-button" aria-label="Add project folder"
        onClick={addProjectFolder} disabled={!ready || busy}>
        <Icon name="plus" size={14} />Add folder
      </button>
    </div>
    {folders.map(folder => {
      const expanded = !collapsedProjects.has(folder.id);
      return <section className="project-group" key={folder.id} aria-label={folder.name}>
        <div className={`project-heading${folder.id === projectId ? " active-project" : ""}`}>
          <button type="button" className="project-name" title={folder.path}
            aria-expanded={expanded} onClick={() => toggleProject(folder.id)}>
            <Icon name="chevron" size={14} />
            <Icon name="folder" size={17} />
            <span>{folder.name}</span>
          </button>
          <div className="project-actions">
            <button type="button" className="icon-button" aria-haspopup="dialog"
              aria-label={`Telete configuration for ${folder.name}`} title="Telete configuration"
              onClick={() => openTelete(folder.id)}>
              <Icon name="settings" size={16} />
            </button>
            <button type="button" className="icon-button"
              aria-label={`New chat in ${folder.name}`} title={`New chat in ${folder.path}`}
              onClick={() => navigation.newChat(folder.id)}>
              <Icon name="plus" size={16} />
            </button>
          </div>
        </div>
        {expanded && <ChatLinks items={projectChats.get(folder.id) ?? noChats} navigation={navigation} ciAttention={ciAttention} />}
      </section>;
    })}
    {projects.error && <div className="sidebar-note" role="alert">
      <p>{projects.error}</p>
      <button type="button" className="text-button" onClick={() => { void projects.load(); }}>Retry loading projects</button>
    </div>}
  </section>;
}

function HistoryList({ navigation, feeds, ciAttention, ready, busy, addProjectFolder, openTelete,
  collapsedProjects, toggleProject }: HistoryProps) {
  const { history, historyCursor, historyType, hasVisibleChats, otherChats } = feeds;
  const emptyMessage = historyCursor ? "No matches in loaded chats" : historyType === "all" ? "No saved chats" : "No chats match the filters";
  return <div className="history-list" aria-busy={history.busy}>
    <ProjectHistory navigation={navigation} feeds={feeds} ciAttention={ciAttention}
      ready={ready} busy={busy} addProjectFolder={addProjectFolder} openTelete={openTelete}
      collapsedProjects={collapsedProjects} toggleProject={toggleProject} />
    <ChatLinks items={otherChats} navigation={navigation} ciAttention={ciAttention} />
    {history.busy && !hasVisibleChats && <output className="sidebar-note loading-chats">Loading chats…</output>}
    {ready && !history.busy && !history.error && !hasVisibleChats && <p className="sidebar-note">{emptyMessage}</p>}
    {history.error && <div className="sidebar-note" role="alert">
      <p>{history.error}</p>
      <button type="button" className="text-button" onClick={() => { void history.load(); }}>Retry</button>
    </div>}
    {historyCursor && <button className="load-history text-button" type="button" disabled={history.busy || !ready}
      onClick={() => { void history.load(historyCursor); }}>{history.busy ? "Loading…" : "Load more chats"}</button>}
  </div>;
}

function HistoryFilters({ feeds }: { feeds: SidebarProps["feeds"] }) {
  const { historyType, setHistoryType, draftApproval, setDraftApproval } = feeds;
  return <div className="history-heading">
    <h2>History</h2>
    <fieldset className="history-filter">
      <legend className="visually-hidden">History types</legend>
      {historyTypeOptions.map(({ value, label }) => <label key={value}>
        <input type="radio" name="history-type" className="visually-hidden" value={value}
          checked={historyType === value} onChange={() => setHistoryType(value)} />
        <span>{label}</span>
      </label>)}
    </fieldset>
    {historyType === "ashtray" && <fieldset className="history-filter">
      <legend className="visually-hidden">Draft approval</legend>
      {draftApprovalOptions.map(({ value, label }) => <label key={value}>
        <input type="radio" name="draft-approval-filter" className="visually-hidden" value={value}
          checked={draftApproval === value} onChange={() => setDraftApproval(value)} />
        <span>{label}</span>
      </label>)}
    </fieldset>}
  </div>;
}

export function ChatSidebar({
  connection, navigation, feeds, ciAttention, busy, anyGenerating, statusText, accountAction, addProjectFolder, openGuidelines,
  openTelete,
}: SidebarProps) {
  const { appState, ready, online } = connection;
  const { newChat, sidebarOpen, setSidebarOpen } = navigation;
  const [collapsedProjects, setCollapsedProjects] = useState(() => new Set<string>());
  const toggleProject = useCallback((projectId: string) => {
    setCollapsedProjects(previous => {
      const next = new Set(previous);
      if (!next.delete(projectId)) next.add(projectId);
      return next;
    });
  }, []);
  return <>
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close history" onClick={() => setSidebarOpen(false)} />}
    <aside className={`sidebar${sidebarOpen ? " sidebar-open" : ""}`} aria-label="Chat history">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-mark"><Icon name="brand" size={20} /></span>
          <span>Principia</span>
        </div>
        <button className="new-chat-button" type="button" onClick={() => newChat()}>
          <Icon name="plus" size={19} />
          <span>New chat</span>
        </button>
      </div>

      <HistoryFilters feeds={feeds} />

      <HistoryList navigation={navigation} feeds={feeds} ciAttention={ciAttention}
        busy={busy} ready={ready} addProjectFolder={addProjectFolder} openTelete={openTelete}
        collapsedProjects={collapsedProjects} toggleProject={toggleProject} />

      <div className="sidebar-footer">
        <button type="button" className="chat-link sidebar-guidelines" aria-haspopup="dialog" onClick={openGuidelines}>
          <Icon name="matrix" size={17} />Ashtray guidelines
        </button>
        <button className="account-button" type="button" onClick={accountAction}
          aria-label={appState.account === "signedIn" && online ? "Codex account" : statusText}
          disabled={appState.connection === "connecting" || busy || (ready && anyGenerating)}>
          <span className="account-icon"><Icon name="account" size={17} /></span>
          <span className="account-label"><strong>Codex</strong>
            <span><i className={`status-dot ${ready && appState.account === "signedIn" ? "connected" : ""}`} />{statusText}</span>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </div>
    </aside>
  </>;
}
