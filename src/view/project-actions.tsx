import { Icon } from "./icon";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { labels } from "./labels";

interface ProjectPickerActions {
  readonly addProjectFolder: () => void;
  readonly openProjectInstructions: (projectId: string) => void;
  readonly openProjectConfiguration: (projectId: string) => void;
}

const ProjectActions = ({
  folder,
  openProjectInstructions,
  openProjectConfiguration,
}: Pick<ProjectPickerActions, "openProjectInstructions" | "openProjectConfiguration"> & { readonly folder: ProjectFolder }): React.ReactNode => {
  const { id, name } = folder;
  const configure = React.useCallback(() => { openProjectConfiguration(id); }, [id, openProjectConfiguration]);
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
      aria-label={`${labels.projectConfiguration} for ${name}`}
      title={labels.projectConfiguration}
      onClick={configure}
    >
      <Icon name="settings" size={16} />
    </button>
  );
  return (
    <div className="project-actions">
      {instructionsButton}
      {configButton}
    </div>
  );
};

export { ProjectActions, type ProjectPickerActions };
