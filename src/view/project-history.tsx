import type { HistoryProps } from "./chat-sidebar-types";
import { ProjectGroup } from "./project-group";
import { ProjectsHeading } from "./projects-heading";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const ProjectHistory = ({
  navigation,
  feeds,
  ciAttention,
  ready,
  busy,
  addProjectFolder,
  deleteChat,
  openProjectInstructions,
  openTelete,
  collapsedProjects,
  toggleProject,
}: HistoryProps): React.ReactNode => {
  const { folders, projects } = feeds;
  const retryProjects = React.useCallback(() => {
    void projects.load();
  }, [projects]);

  const projectGroups = folders.map((folder) => (
    <ProjectGroup
      key={folder.id}
      folder={folder}
      navigation={navigation}
      feeds={feeds}
      ciAttention={ciAttention}
      deleteChat={deleteChat}
      deleteDisabled={!ready || busy}
      toggleProject={toggleProject}
      openProjectInstructions={openProjectInstructions}
      openTelete={openTelete}
      collapsedProjects={collapsedProjects}
    />
  ));
  const sidebarNote = hasText(projects.error) && (
    <div className="sidebar-note" role="alert">
      <p>{projects.error}</p>
      <button type="button" className="text-button" onClick={retryProjects}>
        {labels.retryLoadingProjects}
      </button>
    </div>
  );
  return (
    <section className="projects" aria-labelledby="projects-heading" aria-busy={projects.busy}>
      <ProjectsHeading addProjectFolder={addProjectFolder} ready={ready} busy={busy} />
      {projectGroups}
      {sidebarNote}
    </section>
  );
};

export { ProjectHistory };
