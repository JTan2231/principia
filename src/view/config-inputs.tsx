import { readTeleteFields, writeTeleteFields } from "./telete-field-values";
import type { Draft } from "./config-draft";
import type { Fields } from "./telete-config-source";
import React from "react";
import { TeleteConfigFields } from "./telete-config-fields";
import { editorLabels } from "./telete-editor-labels";

const sourceRows = 12;
const editableFields = (draft: Draft): Fields | false => {
  if (draft.raw) { return readTeleteFields(draft.source); }
  return draft.fields;
};

const ConfigInputs = ({ draft, setDraft }: { readonly draft: Draft; readonly setDraft: (draft: Draft) => void; }): React.ReactNode => {
  const rawId = React.useId();
  const fields = editableFields(draft);
  const setFields = React.useCallback((next: Fields) => {
    setDraft({ ...draft, fields: next, source: writeTeleteFields(next) });
  }, [draft, setDraft]);
  const showFields = React.useCallback(() => { setDraft({ ...draft, fields, raw: false }); }, [draft, fields, setDraft]);
  const showRaw = React.useCallback(() => { setDraft({ ...draft, raw: true }); }, [draft, setDraft]);
  const edit = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft({ ...draft, source: event.target.value });
  }, [draft, setDraft]);
  return <>
    <div className="telete-edit-mode" aria-label="Configuration editor">
      <button type="button" aria-pressed={!draft.raw} disabled={fields === false} onClick={showFields}>{editorLabels.fields}</button>
      <button type="button" aria-pressed={draft.raw} onClick={showRaw}>{editorLabels.raw}</button>
    </div>
    {draft.raw && <div className="telete-field">
      <label className="visually-hidden" htmlFor={rawId}>{editorLabels.raw}</label>
      <textarea id={rawId} className="telete-raw" spellCheck={false} autoCapitalize="off"
        value={draft.source} rows={sourceRows} onChange={edit} />
      {fields === false && <p className="dialog-error" role="alert">{editorLabels.invalidSource}</p>}
    </div>}
    {!draft.raw && fields !== false && <TeleteConfigFields fields={fields} onChange={setFields} />}
  </>;
};
export { ConfigInputs };
