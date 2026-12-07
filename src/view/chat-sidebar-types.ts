import type { ChatSummary } from "./snapshots";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

interface SidebarProps {
  readonly connection: Pick<ReturnType<typeof useWorkspaceConnection>, "appState" | "online" | "ready">;
  readonly navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    "newChat" | "openChat" | "selectedId" | "sidebarOpen" | "setSidebarOpen" | "showSurface" | "surface">;
  readonly feeds: Pick<ReturnType<typeof useChatFeeds>,
    "folders" | "history" | "historyCursor" | "otherChats" | "projectChats" | "projectId" | "projects" |
    "historyType" | "setHistoryType" | "draftApproval" | "setDraftApproval" | "hasVisibleChats" | "listedChats">;
  readonly ciAttention: ReadonlySet<string>;
  readonly busy: boolean;
  readonly anyGenerating: boolean;
  readonly statusText: string;
  readonly accountAction: () => void;
  readonly addProjectFolder: () => void;
  readonly deleteChat: (chat: ChatSummary) => void;
  readonly openGuidelines: () => void;
  readonly openProjectInstructions: (projectId: string) => void;
  readonly openTelete: (projectId: string) => void;
}

type HistoryProps = Pick<SidebarProps, "navigation" | "feeds" | "ciAttention" | "busy" | "addProjectFolder" | "deleteChat" | "openProjectInstructions" | "openTelete"> & {
  readonly ready: boolean;
  readonly collapsedProjects: ReadonlySet<string>;
  readonly toggleProject: (projectId: string) => void;
};

export { type HistoryProps, type SidebarProps };
