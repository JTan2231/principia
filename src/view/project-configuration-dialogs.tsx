import type { AppBridge } from "#src/shared/rpc";
import { ProjectConfigurationDialog } from "./project-configuration-dialog";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import type { useProjectConfiguration } from "./use-project-configuration";

const ProjectConfigurationDialogs = ({ folders, bridge, state, refreshPreview }: {
  readonly folders: readonly ProjectFolder[];
  readonly bridge: AppBridge;
  readonly state: ReturnType<typeof useProjectConfiguration>;
  readonly refreshPreview: () => void;
}): React.ReactNode =>
  folders.filter(folder => state.visited.has(folder.id)).map(folder => <ProjectConfigurationDialog
    key={folder.id} bridge={bridge} project={folder} open={state.openId === folder.id}
    onClose={state.handleClose} refreshPreview={refreshPreview} />);

export { ProjectConfigurationDialogs };
