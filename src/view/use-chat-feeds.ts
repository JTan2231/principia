import { useCallback, useState } from "react";
import type { AppBridge, ChatPage, ChatSummary, ChatType, Page, ProjectFolder } from "../shared/rpc";
import { useFeed } from "./feed";
import { generationFor } from "./use-workspace-connection";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type HistoryType = ChatType | "all";
type DraftApproval = "all" | "approved" | "unapproved";
const historyPageCursor = (page: Page<ChatSummary>) => page.nextCursor;

function groupProjectChats(
  chats: ChatSummary[],
  foldersById: ReadonlyMap<string, ProjectFolder>,
  historyType: HistoryType,
  draftApproval: DraftApproval,
) {
  const projectChats = new Map<string, ChatSummary[]>();
  const otherChats: ChatSummary[] = [];
  for (const item of chats) {
    if (historyType !== "all" && historyType !== (item.type ?? "chat")) continue;
    if (historyType === "ashtray" && draftApproval !== "all" &&
        (item.approved === true) !== (draftApproval === "approved")) continue;
    if (item.projectId && foldersById.has(item.projectId)) {
      const group = projectChats.get(item.projectId) ?? [];
      group.push(item);
      projectChats.set(item.projectId, group);
    } else {
      otherChats.push(item);
    }
  }

  return { projectChats, otherChats };
}

function withPendingChats(history: Page<ChatSummary>[], generations: ReturnType<typeof useWorkspaceConnection>["generations"]) {
  const listedChats = new Map(history.flatMap(page => page.data).map(item => [item.id, item]));
  const pendingChats = generations.flatMap(({ chat: pendingChat }) =>
    pendingChat && !listedChats.has(pendingChat.id) ? [pendingChat] : []);
  return { chats: [...pendingChats, ...listedChats.values()], listedChats };
}

export function useChatFeeds(
  bridge: AppBridge,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
) {
  const { appState, generations, ready, revision, projectRevision, chatRevision } = connection;
  const { selected, selectedId, newProjectId, draftSubmission } = navigation;
  const [historyType, setHistoryType] = useState<HistoryType>("all");
  const [draftApproval, setDraftApproval] = useState<DraftApproval>("all");
  const readHistory = useCallback((cursor?: string) => bridge.listChats({ cursor }), [bridge]);
  const readProjects = useCallback(() => bridge.listProjects(), [bridge]);
  const readChat = useCallback(async (cursor?: string) => {
    if (selectedId === undefined) {
      throw new Error("Select a chat before reading it.");
    }
    return bridge.readChat({ threadId: selectedId, cursor });
  }, [bridge, selectedId]);
  const history = useFeed<Page<ChatSummary>>("history", ready, revision, readHistory, historyPageCursor);
  const projects = useFeed<ProjectFolder[]>("projects", ready, projectRevision, readProjects);
  const chat = useFeed<ChatPage>(selectedId ?? null, ready, chatRevision, readChat);
  const { chats, listedChats } = withPendingChats(history.pages, generations);
  const folders = projects.pages.at(0) ?? [];
  const foldersById = new Map(folders.map(folder => [folder.id, folder]));

  const grouping = groupProjectChats(chats, foldersById, historyType, draftApproval);
  const hasVisibleChats = grouping.projectChats.size > 0 || grouping.otherChats.length > 0;
  const draftGeneration = draftSubmission ? generationFor(appState, draftSubmission.clientId) ?? null : null;
  const live = selectedId ? generations.find(generation => generation.threadId === selectedId) ?? null : draftGeneration;
  const page = chat.pages.at(0);
  const activeChat = page?.chat ?? (selectedId ? listedChats.get(selectedId) ?? selected?.summary ?? live?.chat : undefined);
  const projectId = selected ? (activeChat ? activeChat.projectId : selected.projectId) : newProjectId;
  const project = projectId ? foldersById.get(projectId) : undefined;
  const ashtray = live?.ashtray ?? page?.ashtray;
  const implementationId = ashtray?.implementationClientIds?.at(-1);


  return {
    history, projects, chat, chats, folders, ...grouping, live, draftGeneration, page, activeChat, projectId, project, ashtray, implementationId,
    historyType, setHistoryType, draftApproval, setDraftApproval, hasVisibleChats,
    historyCursor: history.pages.at(-1)?.nextCursor, chatCursor: chat.pages.at(-1)?.nextCursor,
  };
}
