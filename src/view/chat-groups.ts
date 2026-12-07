import type { ChatSummary, Generation, ProjectFolder } from "./snapshots";
import type { ChatType } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";

type HistoryType = ChatType | "all";
type DraftApproval = "all" | "approved" | "unapproved";
interface HistoryFilter { readonly historyType: HistoryType; readonly draftApproval: DraftApproval; }
interface Grouping {
  readonly otherChats: readonly ChatSummary[];
  readonly projectChats: ReadonlyMap<string, readonly ChatSummary[]>;
}
interface HistoryPage { readonly data: readonly ChatSummary[]; readonly nextCursor: string | null; }

const matches = (item: ChatSummary, { historyType, draftApproval }: HistoryFilter): boolean => {
  if (historyType !== "all" && historyType !== (item.type ?? "chat")) { return false; }
  if (historyType === "ashtray" && draftApproval !== "all") { return (item.approved === true) === (draftApproval === "approved"); }
  return true;
};
const groupProjectChats = (chats: readonly ChatSummary[], folders: ReadonlyMap<string, ProjectFolder>, filter: HistoryFilter): Grouping => {
  const projectChats = new Map<string, ChatSummary[]>();
  const otherChats: ChatSummary[] = [];
  for (const item of chats.filter(chat => matches(chat, filter))) {
    if (hasText(item.projectId) && folders.has(item.projectId)) {
      const group = projectChats.get(item.projectId) ?? [];
      group.push(item);
      projectChats.set(item.projectId, group);
    } else { otherChats.push(item); }
  }
  return { otherChats, projectChats };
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

export { type DraftApproval, type HistoryPage, type HistoryType, groupProjectChats, withPendingChats };
