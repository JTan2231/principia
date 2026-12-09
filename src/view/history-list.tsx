import { ChatLinks } from "./chat-links";
import type { HistoryMatcher } from "./history-search";
import type { HistoryProps } from "./chat-sidebar-types";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const lastPage = -1;
const useHistoryResults = (feeds: HistoryProps["feeds"], ready: boolean, matches: HistoryMatcher): {
  readonly items: HistoryProps["feeds"]["chats"];
  readonly loadMore: () => void;
  readonly retry: () => void;
} => {
  const { history: { load, busy, error, pages }, historyCursor, chats } = feeds;
  const items = React.useMemo(() => chats.filter(item => matches(item)), [chats, matches]);
  const visible = new Set(items.map(item => item.id));
  const skipPage = pages.at(lastPage)?.data.every(item => !visible.has(item.id)) === true;
  const loadMore = React.useCallback(() => { if (hasText(historyCursor)) { void load(historyCursor); } }, [load, historyCursor]);
  const retry = React.useCallback(() => { void load(); }, [load]);
  React.useEffect(() => {
    if (ready && !busy && !hasText(error) && skipPage) { loadMore(); }
  }, [ready, busy, error, skipPage, loadMore]);
  return { items, loadMore, retry };
};

const HistoryList = ({ navigation, feeds, ciAttention, ready, busy, deleteChat, closeHistory, matches }: HistoryProps & {
  readonly matches: HistoryMatcher;
}): React.ReactNode => {
  const { history, historyCursor, listedChats, foldersById } = feeds;
  const { items, retry, loadMore } = useHistoryResults(feeds, ready, matches);
  const historyError = hasText(history.error) && <div className="sidebar-note" role="alert">
    <p>{history.error}</p>
    <button type="button" className="text-button" onClick={retry}>{labels.retry}</button>
  </div>;
  let loadLabel = "Load more chats";
  if (history.busy) { loadLabel = "Loading…"; }
  return <div className="history-list" aria-busy={history.busy}>
    <ChatLinks items={items} navigation={navigation} ciAttention={ciAttention} closeHistory={closeHistory}
      foldersById={foldersById} listedChats={listedChats} deleteChat={deleteChat} deleteDisabled={!ready || busy} />
    {history.busy && items.length === 0 && <output className="sidebar-note loading-chats">{labels.loadingChats}</output>}
    {ready && !history.busy && !hasText(history.error) && !hasText(historyCursor) && items.length === 0 && <p className="sidebar-note">{labels.noMatchingChats}</p>}
    {historyError}
    {hasText(historyCursor) && <button className="load-history text-button" type="button" disabled={history.busy || !ready}
      onClick={loadMore}>{loadLabel}</button>}
  </div>;
};
export { HistoryList };
