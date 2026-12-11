import { guidelinesError, useGuidelines } from "./use-guidelines";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import type { GuidelinesBridge } from "./use-guidelines";
import React from "react";
import { isDefined } from "#src/shared/optional";
import { labels } from "./labels";

interface FormProps {
  readonly bridge: GuidelinesBridge;
  readonly projectId: string;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
}

const fieldRows = 6;
const status = { save: "Save", saved: "Guidelines saved.", saving: "Saving…" } as const;

const AshtrayGuidelinesForm = ({ bridge, projectId, busy, onBusyChange }: FormProps): React.ReactNode => {
  const { error, retry, setError, setValue, value } = useGuidelines(bridge, projectId);
  const field = React.useId();
  const help = React.useId();
  const [saved, setSaved] = React.useState(false);
  const persist = React.useCallback(async (guidelines: string): Promise<void> => {
    onBusyChange(true);
    setError("");
    setSaved(false);
    try {
      await bridge.setAshtrayGuidelines({ guidelines, projectId });
      setValue(guidelines);
      setSaved(true);
    } catch (error_) {
      setError(guidelinesError("save", error_));
    }
    onBusyChange(false);
  }, [bridge, onBusyChange, projectId, setError, setValue]);
  const change = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(event.target.value);
    setSaved(false);
  }, [setValue]);
  const submit = React.useCallback((event: React.SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isDefined(value) && !busy) {
      void persist(value.trim() && value);
    }
  }, [busy, persist, value]);
  const editor = isDefined(value) && <>
    <p id={help}>{labels.guidelinesHint}</p>
    <label className="visually-hidden" htmlFor={field}>{labels.ashtrayGuidelines}</label>
    <textarea id={field} aria-describedby={help} rows={fieldRows}
      value={value} maxLength={ASHTRAY_GUIDELINES_MAX_LENGTH} disabled={busy} onChange={change} />
  </>;
  const retrying = !isDefined(value) && error !== "";
  return <form className="project-configuration-form" onSubmit={submit}>
    <div className="dialog-body project-configuration-body">
      {!isDefined(value) && !error && <output>{labels.loadingGuidelines}</output>}
      {editor}
      {saved && <output>{status.saved}</output>}
      {error !== "" && <p className="dialog-error" role="alert">{error}</p>}
    </div>
    <div className="dialog-footer">
      {retrying && <button type="button" className="primary-button" onClick={retry}>{labels.tryAgain}</button>}
      {!retrying && <button type="submit" className="primary-button" disabled={busy || !isDefined(value)}>
        {busy && status.saving}{!busy && status.save}
      </button>}
    </div>
  </form>;
};

export { AshtrayGuidelinesForm };
