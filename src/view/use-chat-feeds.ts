import type { AppState, AshtrayChat, ChatPage, ChatSummary, Generation, ProjectFolder } from "./snapshots";
import type { DraftApproval, HistoryPage, HistoryType } from "./chat-groups";
import { useCallback, useLayoutEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import { generationFor } from "./conversation";
import { hasText } from "#src/shared/text";
import { useFeed } from "./feed";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";
import { withPendingChats } from "./chat-groups";

type Connection = Pick<ReturnType<typeof useWorkspaceConnection>, "appState" | "generations" | "ready" | "revision" | "projectRevision" | "chatRevision">;
type Navigation = Pick<ReturnType<typeof useWorkspaceNavigation>, "position" | "selected" | "selectedId" | "composerProjectId" | "submission">;
type ChatFeedsResult = ReturnType<typeof usePages> & ReturnType<typeof useGroups> & {
  readonly activeChat?: ChatSummary;
  readonly ashtray?: AshtrayChat;
  readonly chatCursor?: string | null;
  readonly historyCursor?: string | null;
  readonly live?: Generation;
  readonly page?: ChatPage;
  readonly project?: ProjectFolder;
  readonly projectId?: string | null;
};
const lastPage = -1;
const historyCursor = (page: HistoryPage, loaded: number, previous: number): string | null => {
  if (loaded < previous) { return page.nextCursor; }
  return "";
};

const usePages = (bridge: AppBridge, connection: Connection, { selectedId, position: { transcript } }: Navigation): {
  readonly history: ReturnType<typeof useFeed<HistoryPage>>;
  readonly chat: ReturnType<typeof useFeed<ChatPage>>;
  readonly projects: ReturnType<typeof useFeed<readonly ProjectFolder[]>>;
} => {
  const { ready, revision, projectRevision, chatRevision } = connection;
  const readHistory = useCallback(async (cursor?: string) => bridge.listChats({ cursor }), [bridge]);
  const readProjects = useCallback(async () => bridge.listProjects(), [bridge]);
  const readChat = useCallback(async (cursor?: string) => {
    if (!hasText(selectedId)) { throw new Error("Select a chat before reading it."); }
    return bridge.readChat({ cursor, threadId: selectedId });
  }, [bridge, selectedId]);
  const history = useFeed<HistoryPage>({ key: "history", pageCursor: historyCursor, read: readHistory, ready, revision });
  const projects = useFeed<readonly ProjectFolder[]>({ key: "projects", read: readProjects, ready, revision: projectRevision });
  const chat = useFeed<ChatPage>({ key: selectedId, pageCursor: transcript.restoreCursor, read: readChat, ready, revision: chatRevision });
  useLayoutEffect(() => { transcript.rememberPage(chat.pages.at(lastPage)); }, [chat.pages, transcript]);
  return { chat, history, projects };
};

type Groups = ReturnType<typeof withPendingChats> & {
  readonly folders: readonly ProjectFolder[];
  readonly foldersById: ReadonlyMap<string, ProjectFolder>;
  readonly historyType: HistoryType;
  readonly draftApproval: DraftApproval;
  readonly deletedChats: ReadonlySet<string>;
  readonly removeFromHistory: (id: string) => void;
  readonly setHistoryType: (value: HistoryType) => void;
  readonly setDraftApproval: (value: DraftApproval) => void;
};
const useGroups = (pages: ReturnType<typeof usePages>, generations: readonly Generation[]): Groups => {
  const [historyType, setHistoryType] = useState<HistoryType>("all");
  const [draftApproval, setDraftApproval] = useState<DraftApproval>("all");
  // A failed or pending refresh can leave older pages in the feed.
  const [deletedChats, setDeletedChats] = useState<ReadonlySet<string>>(() => new Set());
  const removeFromHistory = useCallback((id: string) => {
    setDeletedChats(previous => {
      if (previous.has(id)) { return previous; }
      return new Set([...previous, id]);
    });
  }, []);
  const { chats, listedChats } = withPendingChats(pages.history.pages, generations, deletedChats);
  const folders = pages.projects.pages.at(0) ?? [];
  const foldersById = new Map(folders.map(folder => [folder.id, folder]));
  return { chats, deletedChats, draftApproval, folders, foldersById, historyType, listedChats, removeFromHistory, setDraftApproval, setHistoryType };
};

const liveGeneration = (navigation: Navigation, generations: readonly Generation[], state: AppState): Generation | undefined => {
  if (hasText(navigation.selectedId)) { return generations.find(generation => generation.threadId === navigation.selectedId); }
  return generationFor(state, navigation.submission?.clientId);
};
const projectForChat = (navigation: Navigation, activeChat?: ChatSummary): string | null | undefined => {
  if (!navigation.selected) { return navigation.composerProjectId; }
  if (activeChat) { return activeChat.projectId; }
  return navigation.selected.projectId;
};
const activeSummary = (navigation: Navigation, listed: ReadonlyMap<string, ChatSummary>, live?: Generation): ChatSummary | undefined => {
  if (hasText(navigation.selectedId)) { return listed.get(navigation.selectedId) ?? navigation.selected?.summary ?? live?.chat; }
  return navigation.selected?.summary;
};
const useChatFeeds = (bridge: AppBridge, connection: Connection, navigation: Navigation): ChatFeedsResult => {
  const pages = usePages(bridge, connection, navigation);
  const groups = useGroups(pages, connection.generations);
  const live = liveGeneration(navigation, connection.generations, connection.appState);
  const page = pages.chat.pages.at(0);
  const activeChat = page?.chat ?? activeSummary(navigation, groups.listedChats, live);
  const projectId = projectForChat(navigation, activeChat);
  let ashtray = live?.ashtray ?? page?.ashtray;
  if (!ashtray?.draft && page?.ashtray?.draft) { ({ ashtray } = page); }
  return {
    ...groups, ...pages, activeChat, ashtray, chatCursor: pages.chat.pages.at(lastPage)?.nextCursor,
    historyCursor: pages.history.pages.at(lastPage)?.nextCursor,
    live, page, project: groups.foldersById.get(projectId ?? ""), projectId,
  };
};

export { useChatFeeds };
