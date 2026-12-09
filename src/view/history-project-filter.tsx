import type { HistorySearch, ProjectScope } from "./history-search";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { labels } from "./labels";

const projectScopes: readonly { readonly value: ProjectScope; readonly label: string; }[] = [
  { label: "Any (include chats without a project)", value: "any" },
  { label: "Only (one project)", value: "only" },
  { label: "All (project chats)", value: "all" },
];

const HistoryProjectFilter = ({ search, setSearch, folders }: {
  readonly search: HistorySearch;
  readonly setSearch: React.Dispatch<React.SetStateAction<HistorySearch>>;
  readonly folders: readonly ProjectFolder[];
}): React.ReactNode => {
  const setScope = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const choice = projectScopes.find(item => item.value === event.currentTarget.value);
    if (choice) { setSearch(previous => ({ ...previous, scope: choice.value })); }
  }, [setSearch]);
  const setProject = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const projectId = event.currentTarget.value;
    setSearch(previous => ({ ...previous, projectId }));
  }, [setSearch]);
  const scopeSelector = <label className="history-select">{labels.project}
    <select value={search.scope} onChange={setScope}>{projectScopes.map(option =>
      <option key={option.value} value={option.value}>{option.label}</option>)}</select>
  </label>;
  const folderOptions = folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>);
  const onlySelector = search.scope === "only" && <label className="history-select">{labels.projectFolder}
    <select value={search.projectId} onChange={setProject}>
      <option value="">{labels.selectProject}</option>
      {folderOptions}
    </select>
  </label>;
  return <>{scopeSelector}{onlySelector}</>;
};
export { HistoryProjectFilter };
