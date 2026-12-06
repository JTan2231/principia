import React from "react";
import type { SaveResult } from "./use-config-save";
import { editorLabels } from "./telete-editor-labels";
import { hasText } from "#src/shared/text";

const ConfigSaveResult = ({ result, path, loaded }: { readonly result?: SaveResult; readonly path?: string; readonly loaded: boolean; }): React.ReactNode => {
  if (!result || result.path !== path) { return false; }
  if (hasText(result.error)) { return <p className="dialog-error" role="alert">{result.error}</p>; }
  if (!loaded) { return false; }
  if (hasText(result.commit)) {
    return <output>{editorLabels.saved}<code>{result.commit}</code>{editorLabels.period}</output>;
  }
  return <output>{editorLabels.upToDate}</output>;
};
export { ConfigSaveResult };
