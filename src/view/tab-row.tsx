import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { WorkspaceTab } from "./workspace-tabs";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

interface TabLabel {
  readonly title: string;
  readonly icon: "message" | "matrix" | "monitor";
}

const TabRow = ({ tab, navigation, label, attention }: Pick<SidebarProps, "navigation"> & {
  readonly tab: WorkspaceTab;
  readonly label: TabLabel;
  readonly attention: boolean;
}): React.ReactNode => {
  const { selectTab, closeTab, activeTabId, setSidebarOpen } = navigation;
  const select = React.useCallback(() => { selectTab(tab.id); setSidebarOpen(false); }, [selectTab, setSidebarOpen, tab.id]);
  const close = React.useCallback(() => { closeTab(tab.id); }, [closeTab, tab.id]);
  const notice = attention && <span className="ci-attention" title={labels.ciNeedsAttention}>
    <Icon name="alert" size={14} /><span className="visually-hidden">{labels.ciNeedsAttention}</span>
  </span>;
  return <li className="chat-history-row">
    <button type="button" className="chat-link" onClick={select} aria-current={optionalAttribute(activeTabId === tab.id, "page")} title={label.title}>
      <Icon name={label.icon} size={17} /><span className="chat-link-title">{label.title}</span>
      {notice}
    </button>
    <button type="button" className="icon-button tab-close" aria-label={`Close ${label.title} tab`} title="Close tab" onClick={close}>
      <Icon name="close" size={15} />
    </button>
  </li>;
};

export { type TabLabel, TabRow };
