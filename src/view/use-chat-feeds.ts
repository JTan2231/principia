import type { AshtrayChat, ChatPage, ChatSummary, Generation, ProjectFolder } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { AppBridge, Page } from "#src/shared/rpc";
import { generationFor, type useWorkspaceConnection } from "./use-workspace-connection";
import { useCallback } from "react";
import { useFeed } from "./feed";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

const lastIndex = -1;

interface GroupProjectChatsResult {
  readonly otherChats: readonly ChatSummary[];
  readonly projectChats: ReadonlyMap<string, readonly ChatSummary[]>;
}

interface WithPendingChatsResult {
  readonly chats: readonly ChatSummary[];
  readonly listedChats: ReadonlyMap<string, ChatSummary>;
}

type ChatFeedsResult = ReturnType<typeof groupProjectChats> & {
  readonly activeChat: ChatSummary | undefined;
  readonly ashtray: AshtrayChat | undefined;
  readonly chat: ReturnType<typeof useFeed<ChatPage>>;
  readonly chatCursor: string | null | undefined;
  readonly chats: readonly ChatSummary[];
  readonly draftGeneration: Generation | null;
  readonly folders: readonly ProjectFolder[];
  readonly history: ReturnType<typeof useFeed<Page<ChatSummary>>>;
  readonly historyCursor: string | null | undefined;
  readonly implementationId: string | undefined;
  readonly live: Generation | null;
  readonly page: ChatPage | undefined;
  readonly project: ProjectFolder | undefined;
  readonly projectId: string | null | undefined;
  readonly projects: ReturnType<typeof useFeed<readonly ProjectFolder[]>>;
};

const groupProjectChats = (chats: readonly ChatSummary[], foldersById: ReadonlyMap<string, ProjectFolder>, archived: boolean)  : GroupProjectChatsResult => {
  const projectChats = new Map<string, ChatSummary[]>();
const otherChats: ChatSummary[] = [];
  for (const item of chats) {
    if (!archived && hasText(item.projectId) && foldersById.has(item.projectId)) {
      const group = projectChats.get(item.projectId) ?? [];
      group.push(item);
      projectChats.set(item.projectId, group);
    } else {
      otherChats.push(item);
    }
  }

  return { otherChats, projectChats };
};

const withPendingChats = (history: readonly Page<ChatSummary>[], generations: ReturnType<typeof useWorkspaceConnection>["generations"], archived: boolean)  : WithPendingChatsResult => {
  const listedChats = new Map(history.flatMap(page => page.data).map(item => [item.id, item]));
const pendingChats = archived ? [] : generations.flatMap(({ chat: pendingChat }) =>
    pendingChat && !listedChats.has(pendingChat.id) ? [pendingChat] : []);
  return { chats: [...pendingChats, ...listedChats.values()], listedChats };
};

const useChatFeeds = (
  bridge: AppBridge,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
)  : ChatFeedsResult => {
  const { appState, generations, ready, revision, projectRevision, chatRevision } = connection;
const { archived, selected, selectedId, newProjectId, draftSubmission } = navigation;
const readHistory = useCallback( async (cursor?: string) => bridge.listChats({ archived, cursor }), [archived, bridge]);
const readProjects = useCallback( bridge.listProjects, [bridge]);
const readChat = useCallback(async (cursor?: string) => {
    if (selectedId === undefined) {
      throw new Error("Select a chat before reading it.");
    }
    return bridge.readChat({ cursor, threadId: selectedId });
  }, [bridge, selectedId]);
const history = useFeed<Page<ChatSummary>>(archived ? "archived" : "current", ready, revision, readHistory);
const projects = useFeed<readonly ProjectFolder[]>("projects", ready, projectRevision, readProjects);
const chat = useFeed<ChatPage>(selectedId ?? null, ready, chatRevision, readChat);
const { chats, listedChats } = withPendingChats(history.pages, generations, archived);
const [folders = []] = projects.pages;
const foldersById = new Map(folders.map(folder => [folder.id, folder]));
const grouping = groupProjectChats(chats, foldersById, archived);
const draftGeneration = draftSubmission ? generationFor(appState, draftSubmission.clientId) ?? null : null;
let live = draftGeneration;
if (hasText(selectedId)) { live = generations.find(generation => generation.threadId === selectedId) ?? null; }
const [page] = chat.pages;
const activeChat = page?.chat ?? (hasText(selectedId) ? listedChats.get(selectedId) ?? selected?.summary ?? live?.chat : undefined);
let projectId: string | null | undefined = newProjectId;
if (selected) { projectId = activeChat ? activeChat.projectId : selected.projectId; }
const project = hasText(projectId) ? foldersById.get(projectId) : undefined;
const ashtray = live?.ashtray ?? page?.ashtray;
const implementationId = ashtray?.implementationClientIds?.at(lastIndex);


  return {
    history, projects, chat, chats, folders, ...grouping, live, draftGeneration, page, activeChat, projectId, project, ashtray, implementationId,
    historyCursor: history.pages.at(lastIndex)?.nextCursor, chatCursor: chat.pages.at(lastIndex)?.nextCursor,
  };
};

export { useChatFeeds };
