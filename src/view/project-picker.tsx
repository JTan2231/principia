import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import { ProjectActions } from "./project-actions";
import type { ProjectPickerActions } from "./project-actions";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const projectLabel = "Project";
const workspaceLabel = "Profile workspace";
const folderLabel = "Project folder";

const ProjectPicker = ({ workspace, addProjectFolder, openProjectInstructions, openProjectConfiguration }: ProjectPickerActions & {
  readonly workspace: ChatWorkspace;
}): React.ReactNode => {
  const { feeds: { folders, project, projects }, navigation: { composerProjectId, setComposerProject } } = workspace;
  const disabled = workspace.actions.busy || !workspace.connection.ready;
  const changeProject = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    setComposerProject(event.currentTarget.value);
  }, [setComposerProject]);
  const retryProjects = React.useCallback(() => { void projects.load(); }, [projects]);
  const error = hasText(projects.error) && <div className="sidebar-note" role="alert">
    <p>{projects.error}</p>
    <button type="button" className="text-button" onClick={retryProjects}>{labels.retryLoadingProjects}</button>
  </div>;
  const select = <select className="settings-picker" id="composer-project" value={composerProjectId ?? ""} title={project?.path}
    onChange={changeProject} disabled={disabled}>
    <option value="">{workspaceLabel}</option>
    {hasText(composerProjectId) && !project && <option value={composerProjectId}>{folderLabel}</option>}
    {folders.map(folder => <option key={folder.id} value={folder.id} title={folder.path}>{folder.name}</option>)}
  </select>;
  const add = <button type="button" className="text-button" disabled={disabled} onClick={addProjectFolder}>
    <Icon name="plus" size={14} />{labels.addFolder}
  </button>;
  const controls = project && <ProjectActions folder={project} openProjectInstructions={openProjectInstructions}
    openProjectConfiguration={openProjectConfiguration} />;
  const row = <div className="project-picker-controls">{select}{controls}{add}</div>;
  return <div className="project-picker">
    <label htmlFor="composer-project">{projectLabel}</label>
    {row}
    {error}
  </div>;
};

export { ProjectPicker };
