import type { ChatSummary, ProjectFolder } from "./snapshots";
import { ChatLinks } from "./chat-links";
import type { HistoryProps } from "./chat-sidebar-types";
import { ProjectHeading } from "./project-heading";
import React from "react";

const noChats: readonly ChatSummary[] = [];

const ProjectGroup = ({
  folder,
  feeds,
  navigation,
  ciAttention,
  deleteChat,
  deleteDisabled,
  toggleProject,
  openProjectInstructions,
  openTelete,
  collapsedProjects,
}: Pick<HistoryProps, "feeds" | "navigation" | "ciAttention" | "deleteChat" | "toggleProject" | "openProjectInstructions" | "openTelete" | "collapsedProjects"> & {
  readonly deleteDisabled: boolean;
  readonly folder: ProjectFolder;
}): React.ReactNode => {
  const { listedChats, projectId, projectChats } = feeds;
  const expanded = !collapsedProjects.has(folder.id);
  return (
    <section className="project-group" aria-label={folder.name}>
      <ProjectHeading
        folder={folder}
        navigation={navigation}
        openProjectInstructions={openProjectInstructions}
        openTelete={openTelete}
        toggleProject={toggleProject}
        projectId={projectId}
        expanded={expanded}
      />
      {expanded && (
        <ChatLinks items={projectChats.get(folder.id) ?? noChats} navigation={navigation} ciAttention={ciAttention}
          listedChats={listedChats} deleteChat={deleteChat} deleteDisabled={deleteDisabled} />
      )}
    </section>
  );
};

export { ProjectGroup };
