import type { ComposerView, WorkspaceTab } from "./workspace-tabs";
import { labels, newChatTitles } from "./labels";
import { OpenDraftTab } from "./open-draft-tab";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { TabLabel } from "./tab-row";
import { TabRow } from "./tab-row";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";

type TabProps = Pick<SidebarProps, "bridge" | "navigation" | "feeds" | "runList">;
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

const TabList = ({ navigation, feeds, bridge, runList }: TabProps): React.ReactNode => {
  const [query, setQuery] = React.useState("");
  const search = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => { setQuery(event.currentTarget.value); }, []);
  const rows = navigation.tabs.map(tab => ({ label: tabLabel(tab, feeds), tab } as const))
    .filter(({ label }) => label.title.toLowerCase().includes(query.toLowerCase()));
  return <nav className="tab-navigation" aria-label="Open tabs">
    <input type="search" className="tab-search" placeholder="Search tabs" aria-label="Search tabs" value={query} onChange={search} />
    <ul>{rows.map(({ tab, label }) => {
      if (hasText(label.draftThreadId)) {
        return <OpenDraftTab key={tab.id} tab={tab} label={label} navigation={navigation} threadId={label.draftThreadId}
          bridge={bridge} runList={runList} />;
      }
      return <TabRow key={tab.id} tab={tab} label={label} navigation={navigation} />;
    })}</ul>
    {rows.length === 0 && <p className="sidebar-note">{labels.noMatchingTabs}</p>}
  </nav>;
};
export { TabList };
