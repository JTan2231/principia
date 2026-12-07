import type { HistoryProps } from "./chat-sidebar-types";
import { Icon } from "./icon";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { labels } from "./labels";

const ProjectActions = ({
  folder,
  navigation,
  openProjectInstructions,
  openTelete,
}: Pick<HistoryProps, "openProjectInstructions" | "openTelete" | "navigation"> & { readonly folder: ProjectFolder }): React.ReactNode => {
  const { id, name, path } = folder;
  const startChat = React.useCallback(() => { navigation.newChat(id); }, [id, navigation]);
  const configure = React.useCallback(() => { openTelete(id); }, [id, openTelete]);
  const editInstructions = React.useCallback(() => { openProjectInstructions(id); }, [id, openProjectInstructions]);
  const instructionsButton = (
    <button
      type="button" className="icon-button" aria-haspopup="dialog"
      aria-label={`${labels.projectInstructions} for ${name}`} title={labels.projectInstructions} onClick={editInstructions}
    >
      <Icon name="edit" size={16} />
    </button>
  );
  const configButton = (
    <button
      type="button"
      className="icon-button"
      aria-haspopup="dialog"
      aria-label={`Telete configuration for ${name}`}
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
      aria-label={`New chat in ${name}`}
      title={`New chat in ${path}`}
      onClick={startChat}
    >
      <Icon name="plus" size={16} />
    </button>
  );
  return (
    <div className="project-actions">
      {instructionsButton}
      {configButton}
      {newChatButton}
    </div>
  );
};

export { ProjectActions };
