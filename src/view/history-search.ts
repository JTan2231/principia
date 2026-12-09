import type { ChatSummary } from "./snapshots";
import type { HistoryFilter } from "./chat-groups";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";
import { matchesHistoryType } from "./chat-groups";

type ProjectScope = "any" | "only" | "all";
interface HistorySearch {
  readonly query: string;
  readonly regex: boolean;
  readonly scope: ProjectScope;
  readonly projectId: string;
}
type HistoryMatcher = (item: ChatSummary) => boolean;

const textMatcher = ({ query, regex }: HistorySearch): ((text: string) => boolean) => {
  if (regex) {
    const expression = new RegExp(query, "iu");
    return (text) => expression.test(text);
  }
  const literal = query.toLowerCase();
  return (text) => text.toLowerCase().includes(literal);
};
const matchesProject = (item: ChatSummary, { scope, projectId }: HistorySearch): boolean => {
  if (scope === "only") { return hasText(projectId) && item.projectId === projectId; }
  return scope === "any" || hasText(item.projectId);
};
const historyMatcher = (search: HistorySearch, filter: HistoryFilter): {
  readonly matches?: HistoryMatcher;
  readonly error?: string;
} => {
  try {
    const textMatches = textMatcher(search);
    return { matches: (item) => matchesHistoryType(item, filter) && matchesProject(item, search)
      && (textMatches(displayName(item)) || textMatches(item.preview)) };
  } catch {
    return { error: "Invalid regular expression. Edit the pattern to search." };
  }
};
export { type HistoryMatcher, type HistorySearch, type ProjectScope, historyMatcher };
