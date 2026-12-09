import type { DraftTabIndicator } from "./draft-tab-status";
import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";
import type { WorkspaceTab } from "./workspace-tabs";
import { optionalAttribute } from "./optional-attribute";

interface TabLabel {
  readonly title: string;
  readonly icon: "message" | "matrix" | "monitor";
}

const TabRow = ({ tab, navigation, label, status }: Pick<SidebarProps, "navigation"> & {
  readonly tab: WorkspaceTab;
  readonly label: TabLabel;
  readonly status?: DraftTabIndicator;
}): React.ReactNode => {
  const { selectTab, closeTab, activeTabId, setSidebarOpen } = navigation;
  const select = React.useCallback(() => { selectTab(tab.id); setSidebarOpen(false); }, [selectTab, setSidebarOpen, tab.id]);
  const close = React.useCallback(() => { closeTab(tab.id); }, [closeTab, tab.id]);
  let { title } = label;
  let icon = <Icon name={label.icon} size={17} />;
  if (status) {
    title = `${label.title} · ${status.label}`;
    icon = <span className="draft-tab-status" data-ci-status={status.tone}><Icon name={status.icon} size={16} /></span>;
  }
  return <li className="chat-history-row">
    <button type="button" className="chat-link" onClick={select} aria-current={optionalAttribute(activeTabId === tab.id, "page")} title={title} aria-label={title}>
      {icon}<span className="chat-link-title">{label.title}</span>
    </button>
    <button type="button" className="icon-button tab-close" aria-label={`Close ${label.title} tab`} title="Close tab" onClick={close}>
      <Icon name="close" size={15} />
    </button>
  </li>;
};

export { type TabLabel, TabRow };
