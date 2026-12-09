import { HistoryProjectFilter } from "./history-project-filter";
import type { HistorySearch } from "./history-search";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const HistorySearchFields = ({ search, setSearch, folders, error }: {
  readonly search: HistorySearch;
  readonly setSearch: React.Dispatch<React.SetStateAction<HistorySearch>>;
  readonly folders: readonly ProjectFolder[];
  readonly error?: string;
}): React.ReactNode => {
  const setQuery = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const query = event.currentTarget.value;
    setSearch(previous => ({ ...previous, query }));
  }, [setSearch]);
  const toggleRegex = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const regex = event.currentTarget.checked;
    setSearch(previous => ({ ...previous, regex }));
  }, [setSearch]);
  const searchField = <div className="history-query">
    <input id="dialog-value" type="search" aria-label="Search chat titles and previews" placeholder="Search titles and previews"
      aria-invalid={Boolean(error)} aria-describedby={optionalAttribute(hasText(error), "history-pattern-error")} value={search.query} onChange={setQuery} />
    <label><input type="checkbox" checked={search.regex} onChange={toggleRegex} />{labels.regex}</label>
  </div>;
  const errorNotice = hasText(error) && <p id="history-pattern-error" className="dialog-error" role="alert">{error}</p>;
  return <div className="history-search-fields">
    {searchField}
    {errorNotice}
    <HistoryProjectFilter search={search} setSearch={setSearch} folders={folders} />
  </div>;
};

export { HistorySearchFields };
