import type { ChatSummary, Generation } from "./snapshots";
import type { ChatType } from "#src/shared/rpc";

type HistoryType = ChatType | "all";
type DraftApproval = "all" | "approved" | "unapproved";
interface HistoryFilter { readonly historyType: HistoryType; readonly draftApproval: DraftApproval; }
interface HistoryPage { readonly data: readonly ChatSummary[]; readonly nextCursor: string | null; }

const matchesHistoryType = (item: ChatSummary, { historyType, draftApproval }: HistoryFilter): boolean => {
  if (historyType !== "all" && historyType !== (item.type ?? "chat")) { return false; }
  if (historyType === "ashtray" && draftApproval !== "all") { return (item.approved === true) === (draftApproval === "approved"); }
  return true;
};
const withPendingChats = (
  history: readonly HistoryPage[],
  generations: readonly Generation[],
  deletedChats: ReadonlySet<string>,
): {
  readonly chats: readonly ChatSummary[]; readonly listedChats: ReadonlyMap<string, ChatSummary>;
} => {
  const saved = history.flatMap(page => page.data).filter(item => !deletedChats.has(item.id));
  const listedChats = new Map(saved.map(item => [item.id, item]));
  const pending: ChatSummary[] = [];
  for (const generation of generations) {
    const { chat } = generation;
    if (chat && !chat.draftDiscussion && !listedChats.has(chat.id) && !deletedChats.has(chat.id)) { pending.push(chat); }
  }
  return { chats: [...pending, ...listedChats.values()], listedChats };
};

export { type DraftApproval, type HistoryFilter, type HistoryPage, type HistoryType, matchesHistoryType, withPendingChats };
