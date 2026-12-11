import type { ComposerView, WorkspaceTab } from "./workspace-tabs";
import type { TabIndicator, TabLabel } from "./tab-row";
import { displayName, generationFor } from "./conversation";
import { labels, newChatTitles } from "./labels";
import type { AppState } from "./snapshots";
import { OpenDraftTab } from "./open-draft-tab";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import { TabRow } from "./tab-row";
import { hasText } from "#src/shared/text";
import { isGenerating } from "./use-workspace-connection";

type TabProps = Pick<SidebarProps, "bridge" | "navigation" | "feeds" | "runList" | "sendingThreads"> & {
  readonly appState: AppState;
};
interface WorkspaceLabel extends TabLabel { readonly draftThreadId?: string; }
const savedLabel = (summary: TabProps["feeds"]["activeChat"]): WorkspaceLabel => {
  if (summary?.type === "ashtray") { return { draftThreadId: summary.id, icon: "matrix", title: displayName(summary) }; }
  if (summary?.type === "ashtray-observation") { return { icon: "matrix", title: displayName(summary) }; }
  return { icon: "message", title: displayName(summary) };
};
const composerLabel = (composer: ComposerView): TabLabel => {
  const type = (composer.recoveredOptions ?? composer.options)?.type ?? "chat";
  if (hasText(composer.projectId) && type !== "chat") { return { icon: "matrix", title: newChatTitles[type] }; }
  return { icon: "message", title: newChatTitles.chat };
};
const tabLabel = ({ view }: WorkspaceTab, { activeChat, listedChats }: TabProps["feeds"]): WorkspaceLabel => {
  if (view.kind === "telete") { return { icon: "monitor", title: labels.telete }; }
  if (view.kind === "composer") { return composerLabel(view); }
  if (view.kind === "first-send") { return composerLabel(view.composer); }
  const { chat } = view;
  if (activeChat?.id === chat.id) { return savedLabel(activeChat); }
  return savedLabel(listedChats.get(chat.id) ?? chat.summary);
};

const workingIndicator: TabIndicator = { icon: "gear", label: "Working", tone: "in-progress" };

const isWorking = ({ view }: WorkspaceTab, appState: AppState, workingThreads: ReadonlySet<string>): boolean => {
  if (view.kind === "first-send") { return view.pending || isGenerating(generationFor(appState, view.clientId)); }
  return view.kind === "chat" && workingThreads.has(view.chat.id);
};

const TabList = ({ navigation, feeds, bridge, runList, appState, sendingThreads }: TabProps): React.ReactNode => {
  const [query, setQuery] = React.useState("");
  const search = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => { setQuery(event.currentTarget.value); }, []);
  const workingThreads = new Set(sendingThreads);
  for (const generation of Object.values(appState.generations)) {
    if (hasText(generation.threadId) && isGenerating(generation)) { workingThreads.add(generation.threadId); }
  }
  const rows = navigation.tabs.map(tab => ({ label: tabLabel(tab, feeds), tab } as const))
    .filter(({ label }) => label.title.toLowerCase().includes(query.toLowerCase()));
  return <nav className="tab-navigation" aria-label="Open tabs">
    <input type="search" className="tab-search" placeholder="Search tabs" aria-label="Search tabs" value={query} onChange={search} />
    <ul>{rows.map(({ tab, label }) => {
      if (hasText(label.draftThreadId)) {
        return <OpenDraftTab key={tab.id} tab={tab} label={label} navigation={navigation} threadId={label.draftThreadId}
          bridge={bridge} runList={runList} />;
      }
      const working = label.icon === "message" && isWorking(tab, appState, workingThreads);
      return <TabRow key={tab.id} tab={tab} label={label} navigation={navigation} status={working && workingIndicator} />;
    })}</ul>
    {rows.length === 0 && <p className="sidebar-note">{labels.noMatchingTabs}</p>}
  </nav>;
};
export { TabList };
