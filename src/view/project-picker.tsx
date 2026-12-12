import { WorkOn, useDesktop } from "#devices/view";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import { ProjectActions } from "./project-actions";
import type { ProjectPickerActions } from "./project-actions";
import React from "react";
import { SplitPicker } from "./split-picker";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { targetOf } from "#devices/bridge";

const workspaceLabel = "Profile workspace";

const folderLabel = "Project folder";

const useSelection = (id?: string): { readonly desktop: boolean; readonly target: string } =>
  ({ desktop: useDesktop(), target: targetOf(id) });

const ProjectPicker = ({ workspace, addProjectFolder, openProjectInstructions, openProjectConfiguration }: ProjectPickerActions & {
  readonly workspace: ChatWorkspace;
}): React.ReactNode => {
  const { feeds: { folders, project, projects }, navigation: { composerProjectId, setComposerProject } } = workspace;
  const { desktop, target } = useSelection(composerProjectId);
  const disabled = workspace.actions.busy || !workspace.connection.ready;
  const options = React.useMemo(() => [
    ...[{ label: workspaceLabel, value: "" }].filter(() => !target && desktop),
    ...folders.filter(folder => targetOf(folder.id) === target).map(folder => ({ label: folder.name, title: folder.path, value: folder.id })),
  ], [desktop, folders, target]);
  const retryProjects = React.useCallback(() => { void projects.load(); }, [projects]);
  const error = hasText(projects.error) && <div className="sidebar-note" role="alert">
    <p>{projects.error}</p>
    <button type="button" className="text-button" onClick={retryProjects}>{labels.retryLoadingProjects}</button>
  </div>;
  const select = <SplitPicker id="composer-project" label={labels.project} options={options} disabled={disabled}
    value={composerProjectId ?? ""} unavailableLabel={folderLabel} onChange={setComposerProject} />;
  const add = <button type="button" className="text-button" disabled={disabled} onClick={addProjectFolder}>
    <Icon name="plus" size={14} />{labels.addFolder}
  </button>;
  const controls = project && <ProjectActions folder={project} openProjectInstructions={openProjectInstructions}
    openProjectConfiguration={openProjectConfiguration} />;
  return <div className="project-picker">
    <WorkOn workspace={workspace} />
    {(hasText(target) || desktop) && select}{!target && desktop && controls}{!target && desktop && add}
    {error}
  </div>;
};

export { ProjectPicker };
