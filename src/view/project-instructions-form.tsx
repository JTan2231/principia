import type { InstructionsEditor } from "./use-project-instructions";
import type { ProjectFolder } from "./snapshots";
import { ProjectInstructionsFields } from "./project-instructions-fields";
import React from "react";
import { labels } from "./labels";

const dialogLabels = {
  help: "Principia stores this file outside the checkout and sends its contents to Codex when enabled.",
  loading: "Loading project instructions…",
  save: "Save",
  saving: "Saving…",
};

const ProjectInstructionsForm = ({ editor, folder, onClose }: {
  readonly editor: InstructionsEditor;
  readonly folder: ProjectFolder;
  readonly onClose: () => void;
}): React.ReactNode => {
  const { draft, error, retry, saving, submit, update, validation } = editor;
  const loadFailed = !draft && error !== "";
  const project = `${folder.name} · ${folder.path}`;
  return <form onSubmit={submit}>
    <div className="dialog-body">
      <p>{project}</p>
      <p>{dialogLabels.help}</p>
      {!draft && !loadFailed && <output>{dialogLabels.loading}</output>}
      {draft && <ProjectInstructionsFields draft={draft} saving={saving} validation={validation} onChange={update} />}
      {error !== "" && <p className="dialog-error" role="alert">{error}</p>}
    </div>
    <div className="dialog-footer">
      <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>{labels.cancel}</button>
      {loadFailed && <button type="button" className="primary-button" onClick={retry}>{labels.tryAgain}</button>}
      {!loadFailed && <button type="submit" className="primary-button" disabled={!draft || saving || validation !== ""}>
        {saving && dialogLabels.saving}{!saving && dialogLabels.save}
      </button>}
    </div>
  </form>;
};

export { ProjectInstructionsForm };
