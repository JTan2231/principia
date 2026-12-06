import type { AppBridge } from "#src/shared/rpc";
import type { ProjectFolder } from "./snapshots";
import React from "react";
import { TeleteEditorBody } from "./telete-editor-body";
import { TeleteEditorFooter } from "./telete-editor-footer";
import { editorLabels } from "./telete-editor-labels";
import { useEditorState } from "./use-editor-state";

interface EditorProps {
  readonly bridge: AppBridge;
  readonly project: ProjectFolder;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly refreshPreview: () => void;
}
const useModal = (open: boolean): React.RefObject<HTMLDialogElement | null> => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const element = dialog.current;
    if (open && element?.open === false) { element.showModal(); }
    if (!open && element?.open === true) { element.close(); }
  }, [open]);
  return dialog;
};
const TeleteConfigEditor = ({ bridge, project, open, onClose, refreshPreview }: EditorProps): React.ReactNode => {
  const dialog = useModal(open);
  const body = React.useRef<HTMLDivElement>(null);
  const title = React.useId();
  const { files, drafts, dryRun, result, dirty, valid, saving, save, clear } = useEditorState({ bridge, open, projectId: project.id, refreshPreview });
  const submit = React.useCallback((event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { draft } = drafts;
    if (draft && valid && !saving) {
      body.current?.scrollTo(0, 0);
      void save(draft);
    }
  }, [drafts, save, saving, valid]);
  const start = React.useCallback(() => {
    const { draft } = drafts;
    if (draft && valid && !saving) {
      dryRun.start(draft.document.path, draft.source);
      body.current?.scrollTo(0, 0);
    }
  }, [drafts, dryRun, saving, valid]);
  const refresh = React.useCallback(() => { clear(); drafts.reload(); }, [clear, drafts]);
  const cancel = React.useCallback((event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!saving) { onClose(); }
  }, [onClose, saving]);
  const header = <div className="dialog-header">
    <div><h2 id={title}>{editorLabels.title}</h2><p>{project.name}</p></div>
    <button type="button" className="icon-button" aria-label="Close Telete configuration"
      disabled={saving} onClick={onClose}>{editorLabels.close}</button>
  </div>;
  return <dialog className="confirm-dialog telete-dialog" ref={dialog} aria-labelledby={title} onCancel={cancel}>
    {header}
    <form className="telete-editor" onSubmit={submit}>
      <TeleteEditorBody files={files} drafts={drafts} dryRun={dryRun} result={result}
        valid={valid} saving={saving} dirty={dirty} bodyRef={body} onReload={refresh} />
      <TeleteEditorFooter dirty={dirty} valid={valid} saving={saving}
        running={dryRun.running || dryRun.cancelling} onRun={start} />
    </form>
  </dialog>;
};
export { TeleteConfigEditor };
