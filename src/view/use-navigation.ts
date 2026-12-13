import type { ActivityMessage, AppState, ChatSummary, NewChatDefaults } from "./snapshots";
import type { ComposerView, FirstSend, SelectedChat, WorkspaceTab } from "./workspace-tabs";
import { composerType, findChatTab, findSubmission, finishSubmission, replaceView } from "./workspace-tabs";
import { generationFor, upsertLateActivity } from "./conversation";
import type { ChatType } from "#src/shared/rpc";
import type { TabNavigation } from "./use-tab-navigation";
import { hasText } from "#src/shared/text";
import { optionalAttribute } from "./optional-attribute";
import { useCallback } from "react";
import { useTabNavigation } from "./use-tab-navigation";

interface Selection {
  readonly composerOptions?: NewChatDefaults;
  readonly composerProjectId?: string;
  readonly composerType?: ChatType;
  readonly draftKey: string;
  readonly recoveredOptions?: NewChatDefaults;
  readonly selected?: SelectedChat;
  readonly submission?: FirstSend;
}

interface SubmissionActions {
  readonly failFirstSend: (clientId: string, hasGeneration: boolean) => boolean;
  readonly observeAppState: (state: AppState) => void;
  readonly resolveFirstSend: (clientId: string, threadId: string, summary?: ChatSummary) => void;
  readonly startFirstSend: (clientId: string, draftKey: string) => boolean;
}

type Store = Pick<TabNavigation, "current" | "setTabs">;

interface ComposerActions {
  readonly setComposerOptions: (key: string, options: NewChatDefaults) => void;
  readonly setComposerProject: (projectId?: string | null, tabId?: string) => void;
  readonly updateRecoveredOptions: (changes: NewChatDefaults) => void;
}

const useComposerActions = ({ current, setTabs }: Store): ComposerActions => {
  const updateComposer = useCallback((id: string, changes: Partial<ComposerView>) => {
    const workspace = current.current;
    const tab = workspace.tabs.find(item => item.id === id);
    if (tab?.view.kind === "composer") { setTabs(replaceView(workspace, tab, { ...tab.view, ...changes })); }
  }, [current, setTabs]);

  const setComposerProject = useCallback((projectId?: string | null, tabId?: string) => {
    const workspace = current.current;
    const tab = workspace.tabs.find(item => item.id === (tabId ?? workspace.active.id));
    if (tab?.view.kind === "composer" || tab?.view.kind === "chooser") {
      setTabs(replaceView(workspace, tab, { ...tab.view, projectId }));
    }
  }, [current, setTabs]);

  const setComposerOptions = useCallback((key: string, options: NewChatDefaults) => {
    updateComposer(key, { options });
  }, [updateComposer]);

  const updateRecoveredOptions = useCallback((changes: NewChatDefaults) => {
    const { active } = current.current;
    if (active.view.kind === "composer" && active.view.recoveredOptions) {
      updateComposer(active.id, { recoveredOptions: { ...active.view.recoveredOptions, ...changes } });
    }
  }, [current, updateComposer]);
  return { setComposerOptions, setComposerProject, updateRecoveredOptions };
};

const availableComposer = ({ view }: WorkspaceTab): ComposerView | false => {
  if (view.kind === "composer") { return view; }
  if (view.kind === "first-send" && !view.pending) { return view.composer; }
  return false;
};

const useSubmissionActions = ({ current, setTabs }: Store): SubmissionActions => {
  const startFirstSend = useCallback((clientId: string, draftKey: string) => {
    const workspace = current.current;
    const { active } = workspace;
    if (active.id !== draftKey) { return false; }
    const composer = availableComposer(active);
    if (composer === false) { return false; }
    setTabs(replaceView(workspace, active, { clientId, composer, kind: "first-send", pending: true }));
    return true;
  }, [current, setTabs]);

  const resolveFirstSend = useCallback((clientId: string, threadId: string, summary?: ChatSummary) => {
    const workspace = current.current;
    const tab = findSubmission(workspace, clientId);
    if (tab) { setTabs(finishSubmission(workspace, tab, { id: threadId, projectId: tab.view.composer.projectId, summary })); }
  }, [current, setTabs]);

  const observeAppState = useCallback((state: AppState) => {
    for (const { view } of current.current.tabs) {
      if (view.kind === "first-send") {
        const generation = generationFor(state, view.clientId);
        // A discussion thread is provisional until it accepts a turn.
        if (hasText(generation?.threadId) && (!generation.chat?.draftDiscussion || hasText(generation.turnId))) {
          resolveFirstSend(view.clientId, generation.threadId, generation.chat);
        }
      }
    }
  }, [current, resolveFirstSend]);

  const failFirstSend = useCallback((clientId: string, hasGeneration: boolean) => {
    const workspace = current.current;
    const tab = findSubmission(workspace, clientId);
    if (!tab) { return false; }
    if (hasGeneration) { setTabs(replaceView(workspace, tab, { ...tab.view, pending: false })); }
    else { setTabs(replaceView(workspace, tab, tab.view.composer)); }
    return true;
  }, [current, setTabs]);
  return { failFirstSend, observeAppState, resolveFirstSend, startFirstSend };
};

const navigationSelection = ({ id, view }: Pick<WorkspaceTab, "id" | "view">): Selection => {
  if (view.kind === "chat") { return { draftKey: view.chat.id, selected: view.chat }; }
  if (view.kind === "telete" || view.kind === "framebook") { return { draftKey: id }; }
  if (view.kind === "first-send") { return { ...navigationSelection({ id, view: view.composer }), submission: view }; }
  const selection = { composerProjectId: optionalAttribute(hasText(view.projectId), view.projectId ?? ""), draftKey: id };
  if (view.kind === "chooser") { return selection; }
  return { ...selection, composerOptions: view.options, composerType: composerType(view), recoveredOptions: view.recoveredOptions };
};

interface TabActivity {
  readonly recordLateActivity: (threadId: string, turnId: string, message: ActivityMessage) => void;
}

const useTabActivity = ({ current, setTabs }: Store): TabActivity => {
  const recordLateActivity = useCallback((threadId: string, turnId: string, message: ActivityMessage) => {
    const workspace = current.current;
    const tab = findChatTab(workspace, threadId);
    if (tab?.view.kind === "chat") {
      const { chat } = tab.view;
      const lateActivity = upsertLateActivity(chat.lateActivity ?? new Map(), turnId, message);
      setTabs(replaceView(workspace, tab, { chat: { ...chat, lateActivity }, kind: "chat" }));
    }
  }, [current, setTabs]);
  return { recordLateActivity };
};

const useNavigation = (resetView: () => void, discussion: boolean): Omit<TabNavigation, "current" | "setTabs"> & Selection & ComposerActions & SubmissionActions & TabActivity => {
  const navigation = useTabNavigation(resetView, discussion);
  return { ...navigation, ...navigationSelection({ id: navigation.activeTabId, view: navigation.view }), ...useComposerActions(navigation), ...useSubmissionActions(navigation), ...useTabActivity(navigation) };
};

export type { SelectedChat } from "./workspace-tabs";
export { useNavigation };
