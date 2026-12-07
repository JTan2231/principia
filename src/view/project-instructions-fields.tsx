import type { ProjectInstructions } from "#src/shared/project-instructions";
import React from "react";

const editorRows = 10;
const editorId = "project-instructions-markdown";
const fieldLabels = {
  markdown: "AGENTS.md",
  markdownHelp: "Markdown, up to 32 KiB.",
  mode: "Use Principia’s AGENTS.md",
  modeHelp: "When enabled, Codex uses this file instead of checkout instructions. Keep the file empty to skip checkout instructions. Changes apply to the next turn in this project.",
};

const ProjectInstructionsFields = ({ draft, saving, validation, onChange }: {
  readonly draft: Readonly<ProjectInstructions>;
  readonly saving: boolean;
  readonly validation: string;
  readonly onChange: (draft: Readonly<ProjectInstructions>) => void;
}): React.ReactNode => {
  const changeMode = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    let mode: ProjectInstructions["mode"] = "checkout";
    if (event.currentTarget.checked) { mode = "override"; }
    onChange({ ...draft, mode });
  }, [draft, onChange]);
  const changeMarkdown = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange({ ...draft, markdown: event.currentTarget.value });
  }, [draft, onChange]);

  return <>
    <label className="project-instructions-mode">
      <input type="checkbox" checked={draft.mode === "override"} disabled={saving}
        aria-describedby="project-instructions-help" onChange={changeMode} />
      {fieldLabels.mode}
    </label>
    <p id="project-instructions-help">{fieldLabels.modeHelp}</p>
    <label htmlFor={editorId}>{fieldLabels.markdown}</label>
    <textarea id={editorId} className="project-instructions-markdown" rows={editorRows}
      value={draft.markdown} disabled={saving} spellCheck={false}
      aria-describedby="project-instructions-limit" aria-invalid={validation !== ""} onChange={changeMarkdown} />
    <p id="project-instructions-limit">{fieldLabels.markdownHelp}</p>
    {validation !== "" && <p className="dialog-error" role="alert">{validation}</p>}
  </>;
};

export { ProjectInstructionsFields };
