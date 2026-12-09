import type { ChatSummary, NewChatDefaults } from "./snapshots";
import type { LateActivity } from "./conversation";

interface SelectedChat {
  readonly lateActivity?: LateActivity;
  readonly id: string;
  readonly summary?: ChatSummary;
  readonly projectId?: string | null;
}

interface ComposerView {
  readonly kind: "composer";
  readonly options?: NewChatDefaults;
  readonly projectId?: string | null;
  readonly recoveredOptions?: NewChatDefaults;
}

interface FirstSend {
  readonly kind: "first-send";
  readonly composer: ComposerView;
  readonly clientId: string;
  readonly pending: boolean;
}

type NavigationView = ComposerView | FirstSend | { readonly kind: "chat"; readonly chat: SelectedChat } | { readonly kind: "telete" };

interface WorkspaceTab {
  readonly id: string;
  readonly view: NavigationView;
}

interface WorkspaceTabs {
  readonly active: WorkspaceTab;
  readonly tabs: readonly WorkspaceTab[];
}

const idWords = 4;
const last = -1;
const createTab = (view: NavigationView): WorkspaceTab => ({
  id: `tab-${globalThis.crypto.getRandomValues(new Uint32Array(idWords)).join("-")}`, view,
});

const initialTabs = (): WorkspaceTabs => {
  const active = createTab({ kind: "composer" });
  return { active, tabs: [active] };
};

const replaceView = (workspace: WorkspaceTabs, tab: WorkspaceTab, view: NavigationView): WorkspaceTabs => {
  const replacement = { id: tab.id, view };
  const substitute = (item: WorkspaceTab): WorkspaceTab => {
    if (item.id === tab.id) { return replacement; }
    return item;
  };
  return { active: substitute(workspace.active), tabs: workspace.tabs.map(substitute) };
};

const removeTab = (workspace: WorkspaceTabs, id: string): WorkspaceTabs => {
  const index = workspace.tabs.findIndex(tab => tab.id === id);
  if (index === last) { return workspace; }
  const tabs = workspace.tabs.filter(tab => tab.id !== id);
  if (workspace.active.id !== id) { return { active: workspace.active, tabs }; }
  const active = tabs.at(index) ?? tabs.at(last);
  if (active) { return { active, tabs }; }
  return initialTabs();
};

const findChatTab = (workspace: WorkspaceTabs, threadId: string): WorkspaceTab | undefined =>
  workspace.tabs.find(({ view }) => view.kind === "chat" && view.chat.id === threadId);

const findSubmission = (workspace: WorkspaceTabs, clientId: string): (WorkspaceTab & { readonly view: FirstSend }) | undefined =>
  workspace.tabs.find((tab): tab is WorkspaceTab & { readonly view: FirstSend } => tab.view.kind === "first-send" && tab.view.clientId === clientId);

const finishSubmission = (workspace: WorkspaceTabs, tab: WorkspaceTab, chat: SelectedChat): WorkspaceTabs => {
  const duplicate = findChatTab(workspace, chat.id);
  if (!duplicate) { return replaceView(workspace, tab, { chat, kind: "chat" }); }
  // History can open the new thread before the send reply arrives.
  const tabs = workspace.tabs.filter(item => item.id !== duplicate.id);
  let { active } = workspace;
  if (duplicate.id === active.id) { active = tab; }
  return replaceView({ active, tabs }, tab, { chat, kind: "chat" });
};

export {
  type ComposerView, type FirstSend, type NavigationView, type SelectedChat, type WorkspaceTab, type WorkspaceTabs,
  createTab, findChatTab, findSubmission, finishSubmission, initialTabs, removeTab, replaceView,
};
