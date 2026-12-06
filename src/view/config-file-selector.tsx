import type { ConfigFiles } from "./use-config-files";
import type { DeepReadonly } from "#src/shared/readonly";
import React from "react";
import type { TeleteConfigFile } from "#src/shared/telete-configuration";
import { editorLabels } from "./telete-editor-labels";
import { hasText } from "#src/shared/text";

const fileLabel = (file: DeepReadonly<TeleteConfigFile>): string => {
  if (file.labels.length > 0) { return `${file.path} (${file.labels.join(", ")})`; }
  return file.path;
};
const ConfigFileSelector = ({ files, saving, loaded, dirty, error, onReload }: {
  readonly files: ConfigFiles; readonly saving: boolean; readonly loaded: boolean;
  readonly dirty: boolean; readonly error?: string; readonly onReload: () => void;
}): React.ReactNode => {
  const fileId = React.useId();
  const { path, setSelection, handleRetryFiles } = files;
  const select = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    setSelection(event.target.value);
  }, [setSelection]);
  const options = files.files?.map(file => <option key={file.path} value={file.path}>{fileLabel(file)}</option>);
  const row = hasText(path) && <div className="telete-file">
    <label className="telete-field" htmlFor={fileId}>
      <span>{editorLabels.configurationFile}</span>
      <select id={fileId} value={path} disabled={saving} onChange={select}>{options}</select>
    </label>
    {(loaded || hasText(error)) && <button type="button" className="text-button" disabled={saving} onClick={onReload}>
      {dirty && editorLabels.discard}{!dirty && editorLabels.reload}
    </button>}
  </div>;
  return <>
    {!files.files && !files.error && <output>{editorLabels.loadingFiles}</output>}
    {files.error !== "" && <><p className="dialog-error" role="alert">{files.error}</p>
      <button type="button" className="text-button" onClick={handleRetryFiles}>{editorLabels.retry}</button></>}
    {files.files?.length === 0 && <p>{editorLabels.emptyFiles}</p>}
    {row}
    {hasText(path) && !loaded && !hasText(error) && <output>{editorLabels.loading}</output>}
    {hasText(error) && <p className="dialog-error" role="alert">{error}</p>}
  </>;
};
export { ConfigFileSelector };
