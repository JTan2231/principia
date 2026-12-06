import type { HistoryProps } from "./chat-sidebar-types";
import { Icon } from "./icon";
import type { ProjectFolder } from "./snapshots";
import React from "react";

const ProjectActions = ({
  folder,
  navigation,
  openTelete,
}: Pick<HistoryProps, "openTelete" | "navigation"> & { readonly folder: ProjectFolder }): React.ReactNode => {
  const startChat = React.useCallback(() => {
    navigation.newChat(folder.id);
  }, [folder.id, navigation]);
  const configure = React.useCallback(() => {
    openTelete(folder.id);
  }, [folder.id, openTelete]);
  const configButton = (
    <button
      type="button"
      className="icon-button"
      aria-haspopup="dialog"
      aria-label={`Telete configuration for ${folder.name}`}
      title="Telete configuration"
      onClick={configure}
    >
      <Icon name="settings" size={16} />
    </button>
  );
  const newChatButton = (
    <button
      type="button"
      className="icon-button"
      aria-label={`New chat in ${folder.name}`}
      title={`New chat in ${folder.path}`}
      onClick={startChat}
    >
      <Icon name="plus" size={16} />
    </button>
  );
  return (
    <div className="project-actions">
      {configButton}
      {newChatButton}
    </div>
  );
};

export { ProjectActions };
