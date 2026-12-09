import { AppDialog } from "./app-dialog";
import { HistoryFilters } from "./history-filters";
import { HistoryList } from "./history-list";
import type { HistoryProps } from "./chat-sidebar-types";
import type { HistorySearch } from "./history-search";
import { HistorySearchFields } from "./history-search-fields";
import React from "react";
import { historyMatcher } from "./history-search";
import { labels } from "./labels";

const initialSearch: HistorySearch = { projectId: "", query: "", regex: false, scope: "any" };

const HistoryDialog = (props: HistoryProps): React.ReactNode => {
  const { feeds, closeHistory, navigation, ready, busy, ciAttention, deleteChat } = props;
  const [search, setSearch] = React.useState(initialSearch);
  const { draftApproval, historyType } = feeds;
  const matcher = React.useMemo(() => historyMatcher(search, { draftApproval, historyType }), [search, draftApproval, historyType]);
  const chooseProject = search.scope === "only" && search.projectId === "";
  return <AppDialog title={labels.chatHistory} onCancel={closeHistory} busy={false}>
    <div className="chat-history-dialog">
      <HistorySearchFields search={search} setSearch={setSearch} folders={feeds.folders} error={matcher.error} />
      <HistoryFilters feeds={feeds} />
      {matcher.matches && !chooseProject && <HistoryList navigation={navigation} feeds={feeds} ready={ready} busy={busy}
        ciAttention={ciAttention} deleteChat={deleteChat} closeHistory={closeHistory} matches={matcher.matches} />}
    </div>
  </AppDialog>;
};
export { HistoryDialog };
