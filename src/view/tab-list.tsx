import type { ComposerView, WorkspaceTab } from "./workspace-tabs";
import { labels, newChatTitles } from "./labels";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { TabLabel } from "./tab-row";
import { TabRow } from "./tab-row";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";

type TabProps = Pick<SidebarProps, "navigation" | "feeds" | "ciAttention">;
const savedLabel = (summary: TabProps["feeds"]["activeChat"]): TabLabel => {
  if (summary?.type === "ashtray" || summary?.type === "ashtray-observation") { return { icon: "matrix", title: displayName(summary) }; }
  return { icon: "message", title: displayName(summary) };
};
const composerLabel = (composer: ComposerView): TabLabel => {
  const type = (composer.recoveredOptions ?? composer.options)?.type ?? "chat";
  if (hasText(composer.projectId) && type !== "chat") { return { icon: "matrix", title: newChatTitles[type] }; }
  return { icon: "message", title: newChatTitles.chat };
};
const tabLabel = ({ view }: WorkspaceTab, { activeChat, listedChats }: TabProps["feeds"]): TabLabel => {
  if (view.kind === "telete") { return { icon: "monitor", title: labels.telete }; }
  if (view.kind === "composer") { return composerLabel(view); }
  if (view.kind === "first-send") { return composerLabel(view.composer); }
  const { chat } = view;
  if (activeChat?.id === chat.id) { return savedLabel(activeChat); }
  return savedLabel(listedChats.get(chat.id) ?? chat.summary);
};

const TabList = ({ navigation, feeds, ciAttention }: TabProps): React.ReactNode => {
  const [query, setQuery] = React.useState("");
  const search = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => { setQuery(event.currentTarget.value); }, []);
  const rows = navigation.tabs.map(tab => ({ label: tabLabel(tab, feeds), tab } as const))
    .filter(({ label }) => label.title.toLowerCase().includes(query.toLowerCase()));
  return <nav className="tab-navigation" aria-label="Open tabs">
    <input type="search" className="tab-search" placeholder="Search tabs" aria-label="Search tabs" value={query} onChange={search} />
    <ul>{rows.map(({ tab, label }) => <TabRow key={tab.id} tab={tab} label={label} navigation={navigation}
      attention={tab.view.kind === "chat" && ciAttention.has(tab.view.chat.id)} />)}</ul>
    {rows.length === 0 && <p className="sidebar-note">{labels.noMatchingTabs}</p>}
  </nav>;
};
export { TabList };
