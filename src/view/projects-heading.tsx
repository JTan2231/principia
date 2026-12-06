import type { HistoryProps } from "./chat-sidebar-types";
import { Icon } from "./icon";
import React from "react";
import { labels } from "./labels";

const ProjectsHeading = ({ addProjectFolder, ready, busy }: Pick<HistoryProps, "addProjectFolder" | "ready" | "busy">): React.ReactNode => {
  const projectAdd = <button type="button" className="project-add text-button" aria-label="Add project folder"
    onClick={addProjectFolder} disabled={!ready || busy}>
    <Icon name="plus" size={14} />{labels.addFolder}</button>;
  return <div className="projects-heading">
    <h2 id="projects-heading">{labels.projects}</h2>
    {projectAdd}
  </div>;
};

export { ProjectsHeading };
