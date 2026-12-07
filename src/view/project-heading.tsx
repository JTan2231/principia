import type { HistoryProps } from "./chat-sidebar-types";
import { Icon } from "./icon";
import { ProjectActions } from "./project-actions";
import type { ProjectFolder } from "./snapshots";
import React from "react";

const ProjectHeading = ({
  folder,
  navigation,
  openProjectInstructions,
  openTelete,
  toggleProject,
  projectId,
  expanded,
}: Pick<HistoryProps, "navigation" | "openProjectInstructions" | "openTelete" | "toggleProject"> & {
  readonly folder: ProjectFolder;
  readonly projectId?: string | null;
  readonly expanded: boolean;
}): React.ReactNode => {
  const toggle = React.useCallback(() => {
    toggleProject(folder.id);
  }, [folder.id, toggleProject]);
  const projectName = (
    <button type="button" className="project-name" title={folder.path} aria-expanded={expanded} onClick={toggle}>
      <Icon name="chevron" size={14} />
      <Icon name="folder" size={17} />
      <span>{folder.name}</span>
    </button>
  );
  let projectState = "";
  if (folder.id === projectId) {
    projectState = " active-project";
  }
  return (
    <div className={`project-heading${projectState}`}>
      {projectName}
      <ProjectActions folder={folder} navigation={navigation} openProjectInstructions={openProjectInstructions} openTelete={openTelete} />
    </div>
  );
};

export { ProjectHeading };
