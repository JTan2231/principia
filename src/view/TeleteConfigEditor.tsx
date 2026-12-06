import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import type { AppBridge, ProjectFolder } from "../shared/rpc";
import type { TeleteConfigDocument, TeleteConfigFile, TeleteDryRun, TeleteDryRunStage } from "../shared/telete-configuration";
import { messageFor } from "./feed";
import { TeleteConfigFields } from "./telete-config-fields";
import { isConfigObject, readTeleteFields, writeTeleteFields } from "./telete-config-source";
import type { Fields } from "./telete-config-source";

type Draft = {
  document: TeleteConfigDocument;
  source: string;
  fields: Fields | null;
  raw: boolean;
};

function newDraft(document: TeleteConfigDocument): Draft {
  const fields = readTeleteFields(document.source);
  return { document, source: document.source, fields, raw: fields === null };
}

function useConfigFiles(bridge: AppBridge, projectId: string, open: boolean) {
  const [files, setFiles] = useState<TeleteConfigFile[]>();
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState("");
  useEffect(() => {
    let active = open;
    if (open) {
      void bridge.listTeleteConfigs({ projectId }).then(result => {
        if (!active) return;
        setFiles(result);
        setError(undefined);
      }, (error_: unknown) => {
        if (active) setError(messageFor(error_));
      });
    }
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry requests the project files again.
  }, [bridge, open, projectId, retry]);
  const path = files?.find(file => file.path === selection)?.path ?? files?.[0]?.path;
  function handleRetryFiles() {
    setError(undefined);
    setRetry(value => value + 1);
  }
  return { files, error, path, handleRetryFiles, setSelection };
}

function useConfigDrafts(bridge: AppBridge, projectId: string, path: string | undefined) {
  const [documents, setDocuments] = useState(() => new Map<string, Draft>());
  const [loadError, setLoadError] = useState<{ path: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const draft = path === undefined ? undefined : documents.get(path);
  const loaded = draft !== undefined;
  useEffect(() => {
    let active = true;
    if (path !== undefined && !loaded) {
      void bridge.loadTeleteConfig({ projectId, path }).then(document => {
        if (!active) return;
        setLoadError(undefined);
        setDocuments(previous => new Map(previous).set(path, newDraft(document)));
      }, (error: unknown) => {
        if (active) setLoadError({ path, message: messageFor(error) });
      });
    }
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry requests the selected file again.
  }, [bridge, loaded, path, projectId, retry]);
  const setDraft = useCallback((next: Draft) => {
    setDocuments(previous => new Map(previous).set(next.document.path, next));
  }, []);
  const reload = useCallback(() => {
    if (path === undefined) return;
    setLoadError(undefined);
    setDocuments(previous => {
      const next = new Map(previous);
      next.delete(path);
      return next;
    });
    setRetry(value => value + 1);
  }, [path]);
  return { draft, setDraft, reload, error: loadError?.path === path ? loadError?.message : undefined };
}

type DryRun = { path: string; source: string; run: TeleteDryRun };

function useDryRun(bridge: AppBridge, projectId: string) {
  const [current, setCurrent] = useState<DryRun>();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string>();
  const running = current?.run.phase === "running";
  useEffect(() => bridge.subscribe(event => {
    if (event.type !== "teleteDryRunChanged") return;
    const { run } = event;
    setCurrent(previous => previous?.run.id === run.id ? { ...previous, run } : previous);
  }), [bridge]);

  function start(path: string, source: string) {
    if (running || cancelling) return;
    const runId = crypto.getRandomValues(new Uint32Array(4)).join("-");
    setCancelError(undefined);
    setCurrent({ path, source, run: { id: runId, phase: "running", stages: [] } });
    void bridge.startTeleteDryRun({ projectId, path, source, runId }).catch((error: unknown) => {
      setCurrent(previous => previous?.run.id === runId && previous.run.phase === "running"
        ? { path, source, run: { ...previous.run, phase: "failed", error: messageFor(error) } } : previous);
    });
  }

  const handleCancel = useCallback(() => {
    if (!running || cancelling) return;
    setCancelling(true);
    setCancelError(undefined);
    void bridge.cancelTeleteDryRun({ runId: current.run.id }).catch((error: unknown) => {
      setCancelError(messageFor(error));
    }).finally(() => setCancelling(false));
  }, [bridge, cancelling, current, running]);

  return { current, start, handleCancel, running, cancelling, cancelError };
}

const stageLabels = { analyze: "Analysis", check: "Check" } as const;

function StageOutput({ stage }: { stage: TeleteDryRunStage }) {
  const result = stage.timedOut ? "Timed out" : stage.exitCode === 0 && !stage.error ? "Passed" : "Failed";
  return <details className="telete-stage">
    <summary>{stageLabels[stage.stage]} · {result}</summary>
    {stage.exitCode !== null && <p>Exit code {stage.exitCode}</p>}
    {stage.error && <p>{stage.error}</p>}
    {stage.stdout && <>
      <h4>Standard output</h4>
      <pre>{stage.stdout}</pre>
    </>}
    {stage.stderr && <>
      <h4>Standard error</h4>
      <pre>{stage.stderr}</pre>
    </>}
    {!stage.stdout && !stage.stderr && !stage.error && <p>The command produced no output.</p>}
  </details>;
}

function DryRunResult({ current, currentPath, currentSource, cancelling, cancelError, onCancel }: {
  current: DryRun;
  currentPath?: string;
  currentSource?: string;
  cancelling: boolean;
  cancelError?: string;
  onCancel: () => void;
}) {
  const { run, path, source } = current;
  const running = run.phase === "running";
  const status = {
    running: run.stage === "analyze" ? "Running analysis…" : run.stage === "check" ? "Running check…" : "Preparing dry run…",
    succeeded: "Dry run passed",
    failed: "Dry run failed",
    cancelled: "Dry run cancelled",
  }[run.phase];
  return <section className="telete-result" aria-label="Dry run result">
    <div className="telete-result-heading">
      <output className={run.phase === "failed" ? "dialog-error" : undefined}><strong>{status}</strong></output>
      {running && <button type="button" className="secondary-button" disabled={cancelling} onClick={onCancel}>
        {cancelling ? "Cancelling…" : "Cancel dry run"}
      </button>}
    </div>
    <p><code>{path}</code>{run.commit && <> at commit <code>{run.commit}</code></>}</p>
    {path === currentPath && currentSource !== source && <p>This dry run used an earlier version of the editor contents.</p>}
    {run.error && <p className="dialog-error" role="alert">{run.error}</p>}
    {running && cancelError && <p className="dialog-error" role="alert">{cancelError}</p>}
    {run.stages.map(stage => <StageOutput key={stage.stage} stage={stage} />)}
  </section>;
}

function ConfigInputs({ draft, setDraft }: { draft: Draft; setDraft: (draft: Draft) => void }) {
  const rawId = useId();
  const fields = draft.raw ? readTeleteFields(draft.source) : draft.fields;
  const setFields = useCallback((next: Fields) => {
    setDraft({ ...draft, fields: next, source: writeTeleteFields(next) });
  }, [draft, setDraft]);
  return <>
    <div className="telete-edit-mode" aria-label="Configuration editor">
      <button type="button" aria-pressed={!draft.raw} disabled={fields === null}
        onClick={() => setDraft({ ...draft, fields, raw: false })}>Fields</button>
      <button type="button" aria-pressed={draft.raw}
        onClick={() => setDraft({ ...draft, raw: true })}>Raw JSON</button>
    </div>
    {draft.raw ? <div className="telete-field">
      <label className="visually-hidden" htmlFor={rawId}>Raw JSON</label>
      <textarea id={rawId} className="telete-raw" spellCheck={false} autoCapitalize="off"
        value={draft.source} rows={12} onChange={event => setDraft({ ...draft, source: event.target.value })} />
      {fields === null && <p className="dialog-error" role="alert">Correct the JSON object or remove duplicate fields to open the form.</p>}
    </div> : fields && <TeleteConfigFields fields={fields} onChange={setFields} />}
  </>;
}

function ConfigFileSelector({ files, saving, loaded, dirty, error, onReload }: {
  files: ReturnType<typeof useConfigFiles>;
  saving: boolean;
  loaded: boolean;
  dirty: boolean;
  error?: string;
  onReload: () => void;
}) {
  const fileId = useId();
  const { path } = files;
  return <>
    {!files.files && !files.error && <output>Loading configurations…</output>}
    {files.error && <p className="dialog-error" role="alert">{files.error}</p>}
    {files.error && <button type="button" className="text-button" onClick={files.handleRetryFiles}>Retry loading configurations</button>}
    {files.files?.length === 0 && <p>This project has no Telete configuration files.</p>}
    {path && <div className="telete-file">
      <label className="telete-field" htmlFor={fileId}>
        <span>Configuration file</span>
        <select id={fileId} value={path} disabled={saving} onChange={event => files.setSelection(event.target.value)}>
          {files.files?.map(file => <option key={file.path} value={file.path}>
            {file.labels.length > 0 ? `${file.path} (${file.labels.join(", ")})` : file.path}
          </option>)}
        </select>
      </label>
      {(loaded || error !== undefined) && <button type="button" className="text-button" disabled={saving} onClick={onReload}>
        {dirty ? "Discard edits and reload" : "Reload file"}
      </button>}
    </div>}
    {path && !loaded && !error && <output>Loading configuration…</output>}
    {error && <p className="dialog-error" role="alert">{error}</p>}
  </>;
}

type SaveResult = { path: string; commit?: string; error?: string };

export default function TeleteConfigEditor({ bridge, project, open, onClose, refreshPreview }: {
  bridge: AppBridge;
  project: ProjectFolder;
  open: boolean;
  onClose: () => void;
  refreshPreview: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const title = useId();
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>();
  const files = useConfigFiles(bridge, project.id, open);
  const { path } = files;
  const { draft, setDraft, reload, error } = useConfigDrafts(bridge, project.id, path);
  const dryRun = useDryRun(bridge, project.id);
  const valid = draft !== undefined && isConfigObject(draft.source);
  const dirty = draft !== undefined && draft.source !== draft.document.source;
  const saveResult = result?.path === path ? result : undefined;

  useEffect(() => {
    const element = dialog.current;
    if (open && element?.open === false) element.showModal();
    if (!open && element?.open === true) element.close();
  }, [open]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !path || !valid || saving) return;
    setSaving(true);
    setResult(undefined);
    body.current?.scrollTo(0, 0);
    const { source, document: { version } } = draft;
    void bridge.saveTeleteConfig({ projectId: project.id, path, source, version }).then(({ document, commit }) => {
      setDraft({ ...newDraft(document), raw: draft.raw });
      setResult({ path, commit: commit ?? undefined });
      refreshPreview();
    }, (error_: unknown) => {
      setResult({ path, error: messageFor(error_) });
    }).finally(() => setSaving(false));
  }

  function startDryRun() {
    if (!draft || !path || !valid || saving) return;
    dryRun.start(path, draft.source);
    body.current?.scrollTo(0, 0);
  }

  const handleReloadConfig = useCallback(() => {
    setResult(undefined);
    reload();
  }, [reload]);

  return <dialog className="confirm-dialog telete-dialog" ref={dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <div className="dialog-header">
      <div><h2 id={title}>Telete configuration</h2><p>{project.name}</p></div>
      <button type="button" className="icon-button" aria-label="Close Telete configuration"
        disabled={saving} onClick={onClose}>×</button>
    </div>
    <form className="telete-editor" onSubmit={save}>
      <div className="dialog-body telete-body" ref={body}>
        <ConfigFileSelector files={files} saving={saving} loaded={draft !== undefined} dirty={dirty}
          error={error} onReload={handleReloadConfig} />
        {saveResult?.error && <p className="dialog-error" role="alert">{saveResult.error}</p>}
        {draft && saveResult && !saveResult.error && <output>
          {saveResult.commit ? <>Saved in commit <code>{saveResult.commit}</code>.</> : "The configuration is up to date."}
        </output>}
        {dryRun.current && <DryRunResult current={dryRun.current} currentPath={path} currentSource={draft?.source}
          cancelling={dryRun.cancelling} cancelError={dryRun.cancelError} onCancel={dryRun.handleCancel} />}
        {draft && <fieldset className="telete-inputs" disabled={saving}>
          {!draft.raw && !valid && <p className="dialog-error" role="alert">Correct the field values to make a valid JSON object.</p>}
          <ConfigInputs draft={draft} setDraft={setDraft} />
        </fieldset>}
      </div>
      <div className="dialog-footer telete-footer">
        {dirty && <span>Unsaved changes</span>}
        <button type="button" className="secondary-button" disabled={!valid || saving || dryRun.running || dryRun.cancelling}
          title="Run analysis and checks with the editor values" onClick={startDryRun}>Dry run</button>
        <button type="submit" className="primary-button" disabled={!valid || saving}
          title="Commit this configuration without CI">
          {saving ? "Saving…" : "Save and commit"}
        </button>
      </div>
    </form>
  </dialog>;
}
