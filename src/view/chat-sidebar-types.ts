import type { useChatFeeds } from "./use-chat-feeds";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

interface SidebarProps {
  readonly connection: Pick<ReturnType<typeof useWorkspaceConnection>, "appState" | "online" | "ready">;
  readonly navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    "archived" | "changeHistory" | "newChat" | "selectChat" | "selectedId" | "sidebarOpen" | "setSidebarOpen">;
  readonly feeds: Pick<ReturnType<typeof useChatFeeds>,
    "chats" | "folders" | "history" | "historyCursor" | "otherChats" | "projectChats" | "projectId" | "projects">;
  readonly ciAttention: ReadonlySet<string>;
  readonly busy: boolean;
  readonly anyGenerating: boolean;
  readonly statusText: string;
  readonly accountAction: () => void;
  readonly addProjectFolder: () => void;
  readonly openGuidelines: () => void;
}

type HistoryProps = Pick<SidebarProps, "navigation" | "feeds" | "ciAttention" | "busy" | "addProjectFolder"> & {
  readonly ready: boolean;
};

export { type HistoryProps, type SidebarProps };
