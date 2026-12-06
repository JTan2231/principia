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
  toggleProject,
  openTelete,
  collapsedProjects,
}: Pick<HistoryProps, "feeds" | "navigation" | "ciAttention" | "toggleProject" | "openTelete" | "collapsedProjects"> & {
  readonly folder: ProjectFolder;
}): React.ReactNode => {
  const { projectId, projectChats } = feeds;
  const expanded = !collapsedProjects.has(folder.id);
  return (
    <section className="project-group" aria-label={folder.name}>
      <ProjectHeading
        folder={folder}
        navigation={navigation}
        openTelete={openTelete}
        toggleProject={toggleProject}
        projectId={projectId}
        expanded={expanded}
      />
      {expanded && (
        <ChatLinks items={projectChats.get(folder.id) ?? noChats} navigation={navigation} ciAttention={ciAttention} />
      )}
    </section>
  );
};

export { ProjectGroup };
