import { Icon } from "./icon";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { labels } from "./labels";

interface ProjectPickerActions {
  readonly addProjectFolder: () => void;
  readonly openProjectInstructions: (projectId: string) => void;
  readonly openTelete: (projectId: string) => void;
}

const ProjectActions = ({
  folder,
  openProjectInstructions,
  openTelete,
}: Pick<ProjectPickerActions, "openProjectInstructions" | "openTelete"> & { readonly folder: ProjectFolder }): React.ReactNode => {
  const { id, name } = folder;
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
  return (
    <div className="project-actions">
      {instructionsButton}
      {configButton}
    </div>
  );
};

export { ProjectActions, type ProjectPickerActions };
