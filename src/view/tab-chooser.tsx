import type { ChatWorkspace } from "./use-chat-workspace";
import { ProjectPicker } from "./project-picker";
import type { ProjectPickerActions } from "./project-actions";
import React from "react";
import { SidebarToggle } from "./sidebar-toggle";
import { TabChoice } from "./tab-choice";
import type { TabType } from "./workspace-tabs";
import { WorkspaceNotices } from "./workspace-notices";
import { labels } from "./labels";
import { useDesktop } from "#devices/view";

const choices = ["framebook", "chat", "ashtray", "ashtray-observation"] as const;

const TabChooser = ({
  workspace, addProjectFolder, openProjectInstructions, openProjectConfiguration,
}: ProjectPickerActions & { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { navigation, viewport: { composer } } = workspace;
  const { afterTabRender, chooseTabType, composerProjectId } = navigation;
  const desktop = useDesktop();
  const grid = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { grid.current?.querySelector("button")?.focus(); }, []);
  const choose = React.useCallback((type: TabType) => {
    chooseTabType(type);
    if (type === "framebook") { return; }
    afterTabRender(() => {
      if (type !== "chat" && (composerProjectId ?? "") === "") { globalThis.document.querySelector<HTMLElement>("#composer-project")?.focus(); }
      else { composer.current?.focus(); }
    });
  }, [afterTabRender, chooseTabType, composer, composerProjectId]);

  const header = <header className="workspace-header">
    <div className="workspace-header-main">
      <SidebarToggle navigation={navigation} />
      <h1 className="workspace-heading">{labels.newTab}</h1>
    </div>
    <div className="chat-settings">
      <ProjectPicker workspace={workspace} addProjectFolder={addProjectFolder} openProjectInstructions={openProjectInstructions}
        openProjectConfiguration={openProjectConfiguration} />
    </div>
  </header>;
  const buttons = choices.filter(type => desktop || type !== "framebook").map(type => <TabChoice key={type} type={type} choose={choose} />);
  return <main className="workspace" aria-label={labels.newTab}>
    {header}
    <WorkspaceNotices workspace={workspace} />
    <div className="tab-chooser">
      <div className="tab-choices" ref={grid}>{buttons}</div>
    </div>
  </main>;
};

export { TabChooser };
