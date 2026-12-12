import { Devices } from "#devices/view";
import { Icon } from "./icon";
import React from "react";
import { SidebarBrand } from "./sidebar-brand";
import type { SidebarProps } from "./chat-sidebar-types";
import { labels } from "./labels";
import { optionalAttribute } from "./optional-attribute";

const SidebarHeader = ({ navigation, projectId, openHistory, folders }: Pick<SidebarProps, "navigation"> & {
  readonly folders: SidebarProps["feeds"]["folders"];
  readonly projectId?: string | null;
  readonly openHistory: () => void;
}): React.ReactNode => {
  const { openChooser, openTelete, surface } = navigation;
  const newTab = React.useCallback(() => { openChooser(projectId); }, [openChooser, projectId]);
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
    <Devices folders={folders} />
  </div>;
};
export { SidebarHeader };
