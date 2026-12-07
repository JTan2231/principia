import { AppDialog } from "./app-dialog";
import type { InstructionsBridge } from "./use-project-instructions";
import type { ProjectFolder } from "./snapshots";
import { ProjectInstructionsForm } from "./project-instructions-form";
import React from "react";
import { labels } from "./labels";
import { useProjectInstructions } from "./use-project-instructions";

const ProjectInstructionsDialog = ({ bridge, folder, onClose }: {
  readonly bridge: InstructionsBridge;
  readonly folder: ProjectFolder;
  readonly onClose: () => void;
}): React.ReactNode => {
  const editor = useProjectInstructions({ bridge, onClose, projectId: folder.id });
  return <AppDialog title={labels.projectInstructions} busy={editor.saving} onCancel={onClose}>
    <ProjectInstructionsForm editor={editor} folder={folder} onClose={onClose} />
  </AppDialog>;
};

export { ProjectInstructionsDialog };
