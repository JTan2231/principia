import type { Clipboard } from "./clipboard";
import type { Editor } from "./workspace";
import type { Files } from "./files";
import { Modal } from "./controls";
import React from "react";

interface DialogProps {
  readonly editor: Editor;
  readonly files: Files;
  readonly clipboard: Clipboard;
}

const labels = {
  cancel: "Cancel",
  copied: "Copied",
  copy: "Copy prompt",
  discard: "Discard changes",
  done: "Done",
  ok: "OK",
  save: "Save",
  unsaved: "The workspace contains unsaved changes.",
};

const copyLabel = (copied: boolean): string => {
  if (copied) { return labels.copied; }
  return labels.copy;
};

const Dialogs = ({ editor, files, clipboard }: DialogProps): React.ReactElement => {
  const { closePrompt } = files;
  const dismiss = React.useCallback(() => { editor.setError(""); }, [editor]);
  const cancel = React.useCallback(() => { files.decide("cancel"); }, [files]);
  const discard = React.useCallback(() => { files.decide("discard"); }, [files]);
  const save = React.useCallback(() => { files.decide("save"); }, [files]);
  const copy = React.useCallback(() => { files.copyPrompt(clipboard.clear); }, [files, clipboard.clear]);
  const error = editor.error.length > 0 && <Modal title="Framebook could not complete the action" cancel={dismiss}>
    <p>{editor.error}</p>
    <div className="dialog-actions">
      <button type="button" className="primary" onClick={dismiss}>{labels.ok}</button>
    </div>
  </Modal>;
  const replace = files.replace && <Modal title="Save changes to this workspace?" cancel={cancel}>
    <p>{labels.unsaved}</p>
    <div className="dialog-actions">
      <button type="button" onClick={cancel}>{labels.cancel}</button>
      <button type="button" onClick={discard}>{labels.discard}</button>
      <button type="button" className="primary" onClick={save}>{labels.save}</button>
    </div>
  </Modal>;
  const prompt = files.prompt.length > 0 && <Modal title="Export prompt" cancel={closePrompt}>
    <pre>{files.prompt}</pre>
    <div className="dialog-actions">
      <button type="button" onClick={copy}>{copyLabel(files.copied)}</button>
      <button type="button" className="primary" onClick={closePrompt}>{labels.done}</button>
    </div>
  </Modal>;
  return <>{error}{replace}{prompt}</>;
};

export { Dialogs };
