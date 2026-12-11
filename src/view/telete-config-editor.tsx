import React from "react";
import { TeleteEditorBody } from "./telete-editor-body";
import { TeleteEditorFooter } from "./telete-editor-footer";
import type { useEditorState } from "./use-editor-state";

const TeleteConfigEditor = ({ editor }: { readonly editor: ReturnType<typeof useEditorState> }): React.ReactNode => {
  const body = React.useRef<HTMLDivElement>(null);
  const { files, drafts, dryRun, result, dirty, valid, saving, save, clear } = editor;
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
  return <form className="project-configuration-form" onSubmit={submit}>
    <TeleteEditorBody files={files} drafts={drafts} dryRun={dryRun} result={result}
      valid={valid} saving={saving} dirty={dirty} bodyRef={body} onReload={refresh} />
    <TeleteEditorFooter dirty={dirty} valid={valid} saving={saving}
      running={dryRun.running || dryRun.cancelling} onRun={start} />
  </form>;
};
export { TeleteConfigEditor };
