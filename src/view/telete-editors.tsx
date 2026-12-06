import type { AppBridge } from "#src/shared/rpc";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { TeleteConfigEditor } from "./telete-config-editor";
import type { useTeleteEditors } from "./use-telete-editors";

const TeleteEditors = ({ folders, bridge, state, refreshPreview }: {
  readonly folders: readonly ProjectFolder[];
  readonly bridge: AppBridge;
  readonly state: ReturnType<typeof useTeleteEditors>;
  readonly refreshPreview: () => void;
}): React.ReactNode =>
  folders.filter(folder => state.visited.has(folder.id)).map(folder => <TeleteConfigEditor
    key={folder.id} bridge={bridge} project={folder} open={state.openId === folder.id}
    onClose={state.handleClose} refreshPreview={refreshPreview} />);

export { TeleteEditors };
