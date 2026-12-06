import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import { ASHTRAY_GUIDELINES_MAX_LENGTH } from "../shared/ashtray";
import type { AppBridge } from "../shared/rpc";

function guidelinesError(action: "load" | "save", error: unknown) {
  const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
  return `Could not ${action} Ashtray guidelines.${detail}`;
}

export default function AshtrayGuidelinesForm({ bridge, busy, onBusyChange, onClose }: {
  bridge: Pick<AppBridge, "getAshtrayGuidelines" | "setAshtrayGuidelines">;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const loaded = value !== null;

  useEffect(() => {
    let active = true;
    void bridge.getAshtrayGuidelines().then(guidelines => {
      if (active) setValue(guidelines ?? "");
    }, (error_: unknown) => {
      if (active) setError(guidelinesError("load", error_));
    });
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry starts a new bridge request.
  }, [bridge, retry]);

  useEffect(() => {
    if (!loaded) return;
    const dialog = field.current?.closest("dialog");
    if (dialog && dialog.ownerDocument.activeElement === dialog.querySelector("button")) {
      field.current?.focus();
    }
  }, [loaded]);

  function retryLoad() {
    setError(null);
    setRetry(attempt => attempt + 1);
  }

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (value === null || busy) return;
    onBusyChange(true);
    setError(null);
    void bridge.setAshtrayGuidelines({ guidelines: value }).then(() => {
      onBusyChange(false);
      onClose();
    }, (error_: unknown) => {
      setError(guidelinesError("save", error_));
      onBusyChange(false);
    });
  }

  return <form onSubmit={save}>
    <div className="dialog-body">
      {value === null ? (error === null && <output>Loading guidelines…</output>) : <>
        <p id="guidelines-help">Codex uses these guidelines to create and revise Ashtray drafts.
          Clear the field and save to remove the guidelines.</p>
        <label className="visually-hidden" htmlFor="dialog-value">Ashtray guidelines</label>
        <textarea id="dialog-value" ref={field} aria-describedby="guidelines-help" rows={6} value={value}
          maxLength={ASHTRAY_GUIDELINES_MAX_LENGTH} disabled={busy} onChange={event => setValue(event.target.value)} />
      </>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </div>
    <div className="dialog-footer">
      <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancel</button>
      {value === null && error !== null
        ? <button type="button" className="primary-button" onClick={retryLoad}>Try again</button>
        : <button type="submit" className="primary-button" disabled={busy || value === null}>
          {busy ? "Saving…" : "Save"}
        </button>}
    </div>
  </form>;
}
