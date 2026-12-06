import { ChatLinks } from "./chat-links";
import type { HistoryProps } from "./chat-sidebar-types";
import { ProjectHistory } from "./project-history";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const HistoryList = ({ navigation, feeds, ciAttention, ready, busy, addProjectFolder }: HistoryProps) : React.ReactNode  => {
  const { archived } = navigation;
const { history, historyCursor, chats, otherChats } = feeds;
  let historyHint = "No saved chats";
if (archived) { historyHint = "No archived chats"; }
return <div className="history-list" aria-busy={history.busy}>
    {!archived && <ProjectHistory navigation={navigation} feeds={feeds} ciAttention={ciAttention}
      ready={ready} busy={busy} addProjectFolder={addProjectFolder} />}
    <ChatLinks items={otherChats} navigation={navigation} ciAttention={ciAttention} />
    {history.busy && (chats.length === 0) && <output className="sidebar-note loading-chats">{labels.loadingChats}</output>}
    {ready && !history.busy && !hasText(history.error) && (chats.length === 0) &&
      <p className="sidebar-note">{historyHint}</p>}
    {hasText(history.error) && <div className="sidebar-note" role="alert">
      <p>{history.error}</p>
      <button type="button" className="text-button" onClick={() => { void history.load(); }}>{labels.retry}</button>
    </div>}
    {hasText(historyCursor) && <button className="load-history text-button" type="button" disabled={history.busy || !ready}
      onClick={() => { void history.load(historyCursor); }}>{history.busy ? "Loading…" : "Load more chats"}</button>}
  </div>;
};

export { HistoryList };
