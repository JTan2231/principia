import { guidelinesError, useGuidelines } from "./use-guidelines";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "#src/shared/ashtray";
import type { GuidelinesBridge } from "./use-guidelines";
import React from "react";
import { isDefined } from "#src/shared/optional";
import { labels } from "./labels";

interface FormProps {
  readonly bridge: GuidelinesBridge;
  readonly busy: boolean;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onClose: () => void;
}

const fieldRows = 6;
const focusEditor = (field: Readonly<Pick<HTMLTextAreaElement, "closest" | "focus">> | null): void => {
  const dialog = field?.closest("dialog");
  if (dialog && dialog.ownerDocument.activeElement === dialog.querySelector("button")) {
    field?.focus();
  }
};

const persistGuidelines = async (bridge: GuidelinesBridge, value: string, actions: {
  readonly onBusyChange: (busy: boolean) => void;
  readonly onClose: () => void;
  readonly setError: (message: string) => void;
}): Promise<void> => {
  actions.onBusyChange(true);
  actions.setError("");
  try {
    await bridge.setAshtrayGuidelines({ guidelines: value });
  } catch (error) {
    actions.setError(guidelinesError("save", error));
    return;
  } finally {
    actions.onBusyChange(false);
  }
  actions.onClose();
};

const AshtrayGuidelinesForm = ({ bridge, busy, onBusyChange, onClose }: FormProps): React.ReactNode => {
  const { error, retry, setError, setValue, value } = useGuidelines(bridge);
  const change = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(event.target.value);
  }, [setValue]);
  const submit = React.useCallback((event: React.SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isDefined(value) && !busy) {
      void persistGuidelines(bridge, value, { onBusyChange, onClose, setError });
    }
  }, [bridge, busy, onBusyChange, onClose, setError, value]);
  const editor = isDefined(value) && <>
    <p id="guidelines-help">{labels.guidelinesHint}</p>
    <label className="visually-hidden" htmlFor="dialog-value">{labels.ashtrayGuidelines}</label>
    <textarea id="dialog-value" ref={focusEditor} aria-describedby="guidelines-help" rows={fieldRows}
      value={value} maxLength={ASHTRAY_GUIDELINES_MAX_LENGTH} disabled={busy} onChange={change} />
  </>;
  const retrying = !isDefined(value) && error !== "";
  const saveLabel = { idle: "Save", saving: "Saving…" };
  return <form onSubmit={submit}>
    <div className="dialog-body">
      {!isDefined(value) && !error && <output>{labels.loadingGuidelines}</output>}
      {editor}
      {error !== "" && <p className="dialog-error" role="alert">{error}</p>}
    </div>
    <div className="dialog-footer">
      <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{labels.cancel}</button>
      {retrying && <button type="button" className="primary-button" onClick={retry}>{labels.tryAgain}</button>}
      {!retrying && <button type="submit" className="primary-button" disabled={busy || !isDefined(value)}>
        {busy && saveLabel.saving}{!busy && saveLabel.idle}
      </button>}
    </div>
  </form>;
};

export { AshtrayGuidelinesForm };
