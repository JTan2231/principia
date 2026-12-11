import type { AppBridge } from "#src/shared/rpc";
import { AshtrayGuidelinesForm } from "./ashtray-guidelines-form";
import { DialogHeader } from "./dialog-header";
import { PanelTabs } from "./panel-tabs";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { TeleteConfigEditor } from "./telete-config-editor";
import { labels } from "./labels";
import { useEditorState } from "./use-editor-state";

interface DialogProps {
  readonly bridge: AppBridge;
  readonly project: ProjectFolder;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly refreshPreview: () => void;
}

const tabs = [
  { label: "Telete", value: "telete" },
  { label: labels.ashtrayGuidelines, value: "ashtray" },
] as const;
type Tab = typeof tabs[number]["value"];

interface TabSelection {
  readonly active: Tab;
  readonly guidelinesOpened: boolean;
}
const initialTabs: TabSelection = { active: "telete", guidelinesOpened: false };

const useModal = (open: boolean): React.RefObject<HTMLDialogElement | null> => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const element = dialog.current;
    if (open && element?.open === false) { element.showModal(); }
    if (!open && element?.open === true) { element.close(); }
  }, [open]);
  return dialog;
};

const ProjectConfigurationDialog = ({ bridge, project, open, onClose, refreshPreview }: DialogProps): React.ReactNode => {
  const dialog = useModal(open);
  const title = React.useId();
  const [selection, setSelection] = React.useState(initialTabs);
  const [savingGuidelines, setSavingGuidelines] = React.useState(false);
  const editor = useEditorState({ bridge, open, projectId: project.id, refreshPreview });
  const select = React.useCallback((active: Tab) => {
    setSelection(previous => ({ active, guidelinesOpened: previous.guidelinesOpened || active === "ashtray" }));
  }, []);
  const close = React.useCallback(() => {
    if (editor.saving || savingGuidelines) { return; }
    setSelection(initialTabs);
    onClose();
  }, [editor.saving, onClose, savingGuidelines]);
  const cancel = React.useCallback((event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    close();
  }, [close]);
  const panels = React.useMemo(() => ({
    ashtray: open && selection.guidelinesOpened && <AshtrayGuidelinesForm bridge={bridge} projectId={project.id}
      busy={savingGuidelines} onBusyChange={setSavingGuidelines} />,
    telete: <TeleteConfigEditor editor={editor} />,
  }), [bridge, editor, open, project.id, savingGuidelines, selection.guidelinesOpened]);
  return <dialog className="confirm-dialog project-configuration-dialog" ref={dialog} aria-labelledby={title}
    aria-describedby={`${title}-description`} onCancel={cancel}>
    <DialogHeader title={labels.projectConfiguration} titleId={title} description={project.name} onCancel={close}
      busy={editor.saving || savingGuidelines} />
    <PanelTabs label={labels.projectConfiguration} variant="configuration" options={tabs} value={selection.active} onSelect={select}
      panels={panels} focusPanel />
  </dialog>;
};

export { ProjectConfigurationDialog };
