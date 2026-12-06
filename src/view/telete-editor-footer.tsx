import React from "react";
import { editorLabels } from "./telete-editor-labels";

const TeleteEditorFooter = ({ dirty, valid, saving, running, onRun }: {
  readonly dirty: boolean; readonly valid: boolean; readonly saving: boolean; readonly running: boolean; readonly onRun: () => void;
}): React.ReactNode =>
  <div className="dialog-footer telete-footer">
    {dirty && <span>{editorLabels.unsaved}</span>}
    <button type="button" className="secondary-button" disabled={!valid || saving || running}
      title="Run analysis and checks with the editor values" onClick={onRun}>{editorLabels.dryRun}</button>
    <button type="submit" className="primary-button" disabled={!valid || saving} title="Commit this configuration without CI">
      {saving && editorLabels.saving}{!saving && editorLabels.save}
    </button>
  </div>;
export { TeleteEditorFooter };
