import { Icon } from "./icon";
import React from "react";
import { SidebarBrand } from "./sidebar-brand";
import type { SidebarProps } from "./chat-sidebar-types";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const SidebarHeader = ({ navigation, projectId, openHistory }: Pick<SidebarProps, "navigation"> & {
  readonly projectId?: string | null;
  readonly openHistory: () => void;
}): React.ReactNode => {
  const { newChat, openTelete, selectedId, surface } = navigation;
  const newTab = React.useCallback(() => {
    if (hasText(selectedId)) { newChat(projectId); }
    else { newChat(); }
  }, [newChat, projectId, selectedId]);
  return <div className="sidebar-header">
    <div className="sidebar-brand-row">
      <SidebarBrand />
      <button type="button" className="telete-shortcut" aria-current={optionalAttribute(surface === "telete", "page")} onClick={openTelete}>
        {labels.telete}
      </button>
    </div>
    <button className="new-tab-button" type="button" onClick={newTab}>
      <Icon name="plus" size={19} />{labels.newTab}
    </button>
    <button className="history-button chat-link" type="button" aria-haspopup="dialog" onClick={openHistory}>
      <Icon name="history" size={17} />{labels.chatHistory}
    </button>
  </div>;
};
export { SidebarHeader };
