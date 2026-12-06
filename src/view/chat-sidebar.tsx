import { HistoryList } from "./history-list";
import { Icon } from "./icon";
import type React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";

const ChatSidebar = ({
  connection, navigation, feeds, ciAttention, busy, anyGenerating, statusText, accountAction, addProjectFolder, openGuidelines,
}: SidebarProps) : React.ReactNode  => {
  const { appState, ready, online } = connection;
const { archived, changeHistory, newChat, sidebarOpen, setSidebarOpen } = navigation;
  let sidebarState = "";
if (sidebarOpen) { sidebarState = " sidebar-open"; }
return <>
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close history" onClick={() =>{  setSidebarOpen(false); }} />}
    <aside className={`sidebar${sidebarState}`} aria-label="Chat history">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-mark"><Icon name="brand" size={20} /></span>
          <span>{labels.principia}</span>
        </div>
        <button className="new-chat-button" type="button" onClick={() =>{  newChat(); }}>
          <Icon name="plus" size={19} />
          <span>{labels.newChat}</span>
        </button>
      </div>

      <div className="history-heading">
        <h2>{labels.history}</h2>
        <div className="history-modes" aria-label="History filter">
          <button type="button" aria-pressed={!archived} onClick={() =>{  changeHistory(false); }}>{labels.recent}</button>
          <button type="button" aria-pressed={archived} onClick={() =>{  changeHistory(true); }}>{labels.archived}</button>
        </div>
      </div>

      <HistoryList navigation={navigation} feeds={feeds} ciAttention={ciAttention}
        busy={busy} ready={ready} addProjectFolder={addProjectFolder} />

      <div className="sidebar-footer">
        <button type="button" className="chat-link sidebar-guidelines" aria-haspopup="dialog" onClick={openGuidelines}>
          <Icon name="matrix" size={17} />{labels.ashtrayGuidelines}</button>
        <button className="account-button" type="button" onClick={accountAction}
          aria-label={appState.account === "signedIn" && online ? "Codex account" : statusText}
          disabled={appState.connection === "connecting" || busy || (ready && anyGenerating)}>
          <span className="account-icon"><Icon name="account" size={17} /></span>
          <span className="account-label"><strong>{labels.codex}</strong>
            <span><i className={`status-dot ${ready && appState.account === "signedIn" ? "connected" : ""}`} />{statusText}</span>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </div>
    </aside>
  </>;
};

export { ChatSidebar };
