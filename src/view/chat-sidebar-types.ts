import type { AppBridge } from "#src/shared/rpc";
import type { ChatSummary } from "./snapshots";
import type { RunList } from "./use-managed-ci";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

interface SidebarProps {
  readonly bridge: AppBridge;
  readonly runList: RunList;
  readonly connection: Pick<ReturnType<typeof useWorkspaceConnection>, "appState" | "online" | "ready">;
  readonly navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    "newChat" | "openChat" | "openTelete" | "selectedId" | "sidebarOpen" | "setSidebarOpen" |
    "tabs" | "activeTabId" | "selectTab" | "closeTab" | "surface">;
  readonly feeds: Pick<ReturnType<typeof useChatFeeds>,
    "folders" | "foldersById" | "history" | "historyCursor" | "chats" | "activeChat" | "projectId" |
    "historyType" | "setHistoryType" | "draftApproval" | "setDraftApproval" | "listedChats">;
  readonly sendingThreads: ReadonlySet<string>;
  readonly ciAttention: ReadonlySet<string>;
  readonly busy: boolean;
  readonly anyGenerating: boolean;
  readonly statusText: string;
  readonly accountAction: () => void;
  readonly deleteChat: (chat: ChatSummary) => void;
  readonly openGuidelines: () => void;
}

type HistoryProps = Pick<SidebarProps, "navigation" | "feeds" | "ciAttention" | "busy" | "deleteChat"> & {
  readonly ready: boolean;
  readonly closeHistory: () => void;
};

export { type HistoryProps, type SidebarProps };
