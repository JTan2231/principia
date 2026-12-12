import { AppDialog } from "./app-dialog";
import { DeviceFilter } from "#devices/view";
import { HistoryFilters } from "./history-filters";
import { HistoryList } from "./history-list";
import type { HistoryProps } from "./chat-sidebar-types";
import type { HistorySearch } from "./history-search";
import { HistorySearchFields } from "./history-search-fields";
import React from "react";
import { historyMatcher } from "./history-search";
import { labels } from "./labels";
import { targetOf } from "#devices/bridge";

const initialSearch: HistorySearch = { projectId: "", query: "", regex: false, scope: "any" };

const HistoryDialog = (props: HistoryProps): React.ReactNode => {
  const { feeds, closeHistory, navigation, ready, busy, ciAttention, deleteChat } = props;
  const [device, setDevice] = React.useState("*");
  const [search, setSearch] = React.useState(initialSearch);
  const { draftApproval, historyType } = feeds;
  const matcher = React.useMemo(() => historyMatcher(search, { draftApproval, historyType }), [search, draftApproval, historyType]);
  const match = React.useCallback((item: HistoryProps["feeds"]["chats"][number]) =>
    (device === "*" || targetOf(item.id) === device) && Boolean(matcher.matches?.(item)), [device, matcher]);
  const chooseProject = search.scope === "only" && search.projectId === "";
  return <AppDialog title={labels.chatHistory} onCancel={closeHistory} busy={false}>
    <div className="chat-history-dialog">
      <HistorySearchFields search={search} setSearch={setSearch} folders={feeds.folders} error={matcher.error} />
      <DeviceFilter value={device} change={setDevice} />
      <HistoryFilters feeds={feeds} />
      {matcher.matches && !chooseProject && <HistoryList navigation={navigation} feeds={feeds} ready={ready} busy={busy}
        ciAttention={ciAttention} deleteChat={deleteChat} closeHistory={closeHistory} matches={match} />}
    </div>
  </AppDialog>;
};
export { HistoryDialog };
