import type { ChatSummary, NewChatDefaults } from "./snapshots";
import type { NavigationView, SelectedChat, WorkspaceTab, WorkspaceTabs } from "./workspace-tabs";
import { createTab, findChatTab, initialTabs, removeTab, replaceView } from "./workspace-tabs";
import { useCallback, useRef, useState } from "react";

interface TabNavigation {
  readonly activeTabId: string;
  readonly closeChat: (threadId: string) => void;
  readonly closeTab: (id: string) => void;
  readonly current: React.RefObject<WorkspaceTabs>;
  readonly isOpenComposer: (id: string) => boolean;
  readonly isCurrentChat: (threadId: string) => boolean;
  readonly openChat: (chat: SelectedChat) => void;
  readonly openComposer: (projectId?: string | null, recoveredOptions?: NewChatDefaults) => string;
  readonly openTelete: () => void;
  readonly rememberChat: (summary: ChatSummary) => void;
  readonly selectTab: (id: string) => void;
  readonly setTabs: (workspace: WorkspaceTabs) => void;
  readonly tabs: readonly WorkspaceTab[];
  readonly view: NavigationView;
}

const useTabStore = (resetView: () => void): Pick<TabNavigation, "activeTabId" | "current" | "setTabs" | "tabs" | "view"> => {
  const [workspace, setWorkspace] = useState(initialTabs);
  // Bridge notifications and send replies can arrive between React renders.
  const current = useRef(workspace);
  const setTabs = useCallback((next: WorkspaceTabs) => {
    const previous = current.current;
    if (next === previous) { return; }
    current.current = next;
    setWorkspace(next);
    if (next.active.id !== previous.active.id) { resetView(); }
  }, [resetView]);
  return { activeTabId: workspace.active.id, current, setTabs, tabs: workspace.tabs, view: workspace.active.view };
};

const useOpenTabs = ({ current, setTabs }: Pick<TabNavigation, "current" | "setTabs">, discussion: boolean): Pick<TabNavigation, "openComposer" | "openChat" | "openTelete" | "selectTab"> => {
  const selectTab = useCallback((id: string) => {
    const workspace = current.current;
    const active = workspace.tabs.find(tab => tab.id === id);
    if (active) { setTabs({ ...workspace, active }); }
  }, [current, setTabs]);

  const openTab = useCallback((view: NavigationView, existing?: WorkspaceTab) => {
    if (existing) { selectTab(existing.id); return existing.id; }
    const active = createTab(view);
    setTabs({ active, tabs: [...current.current.tabs, active] });
    return active.id;
  }, [current, selectTab, setTabs]);

  const openComposer = useCallback((projectId?: string | null, recoveredOptions?: NewChatDefaults) => {
    const composer = { kind: "composer", projectId, recoveredOptions } as const;
    if (discussion && !recoveredOptions) { return openTab(composer, current.current.tabs.find(tab => tab.view.kind === "composer")); }
    return openTab(composer);
  }, [current, discussion, openTab]);
  const openChat = useCallback((chat: SelectedChat) => {
    openTab({ chat, kind: "chat" }, findChatTab(current.current, chat.id));
  }, [current, openTab]);

  const openTelete = useCallback(() => {
    openTab({ kind: "telete" }, current.current.tabs.find(tab => tab.view.kind === "telete"));
  }, [current, openTab]);

  return { openChat, openComposer, openTelete, selectTab };
};

const useTabNavigation = (resetView: () => void, discussion: boolean): TabNavigation => {
  const store = useTabStore(resetView);
  const { current, setTabs } = store;
  const open = useOpenTabs(store, discussion);
  const rememberChat = useCallback((summary: ChatSummary) => {
    const workspace = current.current;
    const tab = findChatTab(workspace, summary.id);
    if (tab?.view.kind === "chat" && tab.view.chat.summary !== summary) {
      setTabs(replaceView(workspace, tab, { chat: { ...tab.view.chat, summary }, kind: "chat" }));
    }
  }, [current, setTabs]);

  const closeTab = useCallback((id: string) => { setTabs(removeTab(current.current, id)); }, [current, setTabs]);
  const closeChat = useCallback((threadId: string) => {
    const tab = findChatTab(current.current, threadId);
    if (tab) { closeTab(tab.id); }
  }, [closeTab, current]);

  const isOpenComposer = useCallback((id: string) =>
    current.current.tabs.some(tab => tab.id === id && (tab.view.kind === "composer" || tab.view.kind === "first-send")), [current]);
  const isCurrentChat = useCallback((threadId: string) => {
    const { view } = current.current.active;
    return view.kind === "chat" && view.chat.id === threadId;
  }, [current]);
  return { ...store, ...open, closeChat, closeTab, isCurrentChat, isOpenComposer, rememberChat };
};

export { type TabNavigation, useTabNavigation };
