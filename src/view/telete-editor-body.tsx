import { ConfigFileSelector } from "./config-file-selector";
import type { ConfigFiles } from "./use-config-files";
import { ConfigInputs } from "./config-inputs";
import { ConfigSaveResult } from "./config-save-result";
import type { DraftState } from "./use-config-drafts";
import { DryRunResult } from "./dry-run-result";
import type { DryRunState } from "./use-dry-run";
import React from "react";
import type { SaveResult } from "./use-config-save";
import { editorLabels } from "./telete-editor-labels";

interface BodyProps {
  readonly files: ConfigFiles;
  readonly drafts: DraftState;
  readonly dryRun: DryRunState;
  readonly result?: SaveResult;
  readonly saving: boolean;
  readonly dirty: boolean;
  readonly valid: boolean;
  readonly bodyRef: React.RefObject<HTMLDivElement | null>;
  readonly onReload: () => void;
}
const TeleteEditorBody = ({ files, drafts, dryRun, result, saving, dirty, valid, bodyRef, onReload }: BodyProps): React.ReactNode => {
  const { draft, setDraft } = drafts;
  const { path } = files;
  return <div className="dialog-body project-configuration-body telete-body" ref={bodyRef}>
    <ConfigFileSelector files={files} saving={saving} loaded={Boolean(draft)} dirty={dirty} error={drafts.error} onReload={onReload} />
    <ConfigSaveResult result={result} path={path} loaded={Boolean(draft)} />
    <DryRunResult state={dryRun} currentPath={path} currentSource={draft?.source} />
    {draft && <fieldset className="telete-inputs" disabled={saving}>
      {!draft.raw && !valid && <p className="dialog-error" role="alert">{editorLabels.invalidFields}</p>}
      <ConfigInputs draft={draft} setDraft={setDraft} />
    </fieldset>}
  </div>;
};
export { TeleteEditorBody };
