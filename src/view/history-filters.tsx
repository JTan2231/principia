import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";

const historyTypeOptions = [
  { label: "All", value: "all" },
  { label: "Chat", value: "chat" },
  { label: labels.ashtrayDraft, value: "ashtray" },
  { label: labels.ashtrayObservation, value: "ashtray-observation" },
] as const;

const draftApprovalOptions = [
  { label: "All", value: "all" },
  { label: "Approved", value: "approved" },
  { label: "Unapproved", value: "unapproved" },
] as const;

const HistoryFilters = ({ feeds }: { readonly feeds: SidebarProps["feeds"] }): React.ReactNode => {
  const { historyType, setHistoryType, draftApproval, setDraftApproval } = feeds;
  const chooseHistoryType = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const choice = historyTypeOptions.find(option => option.value === event.currentTarget.value);
    if (choice) { setHistoryType(choice.value); }
  }, [setHistoryType]);

  const chooseApproval = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const choice = draftApprovalOptions.find(option => option.value === event.currentTarget.value);
    if (choice) { setDraftApproval(choice.value); }
  }, [setDraftApproval]);

  const labelContent = historyTypeOptions.map(({ value, label }) => <label key={value}>
    <input type="radio" name="history-type" className="visually-hidden" value={value}
      checked={historyType === value} onChange={chooseHistoryType} />
    <span>{label}</span>
  </label>);
  const historyFilter = <fieldset className="history-filter history-type-filter">
    <legend className="visually-hidden">{labels.historyTypes}</legend>
    {labelContent}
  </fieldset>;
  const historyFilterContent = historyType === "ashtray" && <fieldset className="history-filter">
    <legend className="visually-hidden">{labels.draftApproval}</legend>
    {draftApprovalOptions.map(({ value, label }) => <label key={value}>
      <input type="radio" name="draft-approval-filter" className="visually-hidden" value={value}
        checked={draftApproval === value} onChange={chooseApproval} />
      <span>{label}</span>
    </label>)}
  </fieldset>;
  return <div className="history-heading">
    <h2>{labels.history}</h2>
    {historyFilter}
    {historyFilterContent}
  </div>;
};

export { HistoryFilters };
