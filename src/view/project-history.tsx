import { ChatLinks } from "./chat-links";
import type { ChatSummary } from "./snapshots";
import type { HistoryProps } from "./chat-sidebar-types";
import { Icon } from "./icon";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const noChats: readonly ChatSummary[] = [];

const ProjectHistory = ({ navigation, feeds, ciAttention, ready, busy, addProjectFolder }: HistoryProps) : React.ReactNode  => {
  const { folders, projectChats, projectId, projects } = feeds;
  return <section className="projects" aria-labelledby="projects-heading" aria-busy={projects.busy}>
    <div className="projects-heading">
      <h2 id="projects-heading">{labels.projects}</h2>
      <button type="button" className="project-add text-button" aria-label="Add project folder"
        onClick={addProjectFolder} disabled={!ready || busy}>
        <Icon name="plus" size={14} />{labels.addFolder}</button>
    </div>
    {folders.map(folder => <section className="project-group" key={folder.id} aria-label={folder.name}>
      <div className={`project-heading${folder.id === projectId ? " active-project" : ""}`}>
        <span className="project-name" title={folder.path}><Icon name="folder" size={17} /><span>{folder.name}</span></span>
        <button type="button" className="icon-button project-new-chat"
          aria-label={`New chat in ${folder.name}`} title={`New chat in ${folder.path}`}
          onClick={() =>{  navigation.newChat(folder.id); }}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      <ChatLinks items={projectChats.get(folder.id) ?? noChats} navigation={navigation} ciAttention={ciAttention} />
    </section>)}
    {hasText(projects.error) && <div className="sidebar-note" role="alert">
      <p>{projects.error}</p>
      <button type="button" className="text-button" onClick={() => { void projects.load(); }}>{labels.retryLoadingProjects}</button>
    </div>}
  </section>;
};

export { ProjectHistory };
