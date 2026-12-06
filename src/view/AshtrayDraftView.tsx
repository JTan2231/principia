import type { ManagedCiOptions, ManagedCiScope } from "../shared/managed-ci";
import { ciEndpointLabels } from "./managed-ci";
import { useCallback, useId, useMemo, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ashtrayCellKey } from "../shared/ashtray";
import type { AshtrayCellComment, AshtrayChange, AshtrayDraft } from "../shared/ashtray";
import type { PermissionMode } from "../shared/rpc";
import type { DraftReview, RevisionControls } from "./ashtray-review";
import { Markdown } from "./Markdown";

const operations = [
  { value: "addition", label: "Add" },
  { value: "modification", label: "Modify" },
  { value: "removal", label: "Remove" },
] as const;

type Operation = AshtrayChange["kind"];
type CellTarget = Omit<AshtrayCellComment, "text">;

function DraftTabs<Tab extends string>({ label, className, options, value, onSelect, children, focusPanel = false }: {
  label: string;
  className: string;
  options: readonly { value: Tab; label: string; count?: number }[];
  value: Tab;
  onSelect: (value: Tab) => void;
  children: ReactNode;
  focusPanel?: boolean;
}) {
  const id = useId();
  const selected = options.findIndex(option => option.value === value);

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = (selected + options.length - 1) % options.length; break;
      case "ArrowRight": next = (selected + 1) % options.length; break;
      case "Home": next = 0; break;
      case "End": next = options.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
    onSelect(options[next].value);
  }

  return <>
    <div className={`ashtray-tabs ashtray-${className}-tabs`} role="tablist" aria-label={label}>
      {options.map((option, index) => <button type="button" key={option.value} role="tab"
        id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={index === selected}
        tabIndex={index === selected ? 0 : -1} onClick={() => onSelect(option.value)} onKeyDown={navigate}>
        {option.label}
        {option.count !== undefined && <span className="ashtray-tab-count">{option.count}</span>}
      </button>)}
    </div>
    {options.map((option, index) => <div key={option.value} className={`ashtray-${className}-panel`} role="tabpanel"
      id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} hidden={index !== selected}
      tabIndex={focusPanel && index === selected ? 0 : undefined}>
      {index === selected && children}
    </div>)}
  </>;
}

function focusComment(input: HTMLTextAreaElement | null) {
  input?.focus();
}

function DraftCell({ row, column, layer, operation, entries, openLink, review, openCell, toggle }: {
  row: string;
  column: string;
  layer: string;
  operation: Operation;
  entries?: AshtrayChange[];
  openLink: (url: string) => void;
  review?: DraftReview;
  openCell?: string;
  toggle: (key: string) => void;
}) {
  const inputId = useId();
  const target: CellTarget = { layer, kind: operation, pair: [row, column] };
  const key = ashtrayCellKey(target);
  const expanded = openCell === key;
  const label = row === column ? row : `${row} and ${column}`;
  const comment = review?.comments?.get(key)?.text ?? "";
  const editable = Boolean(review && !review.disabled);
  const action = expanded ? "Close comment" : comment.trim() ? "Edit comment" : "Add comment";

  return <td className={row === column ? "ashtray-same-system" : undefined}
    data-reviewable={editable && !expanded ? "" : undefined}
    onClick={event => {
      const source = event.target;
      if (editable && !expanded && source instanceof Element &&
          !source.closest("a, button, label, textarea") && !globalThis.getSelection()?.toString()) toggle(key);
    }}>
    {entries ? <ul className="ashtray-changes">{entries.map(entry => <li key={entry.id}>
      <div className="ashtray-change-id">c{entry.id}</div>
      <Markdown text={entry.text} openLink={openLink} />
      {entry.references && <dl className="ashtray-references">
        <dt>References</dt>
        <dd><Markdown text={entry.references} openLink={openLink} lineBreaks /></dd>
      </dl>}
    </li>)}</ul> : <span className="visually-hidden">No changes</span>}
    {review && <div className="ashtray-cell-review">
      <button type="button" className="text-button" aria-label={`${action} for ${label}`}
        aria-expanded={expanded} aria-controls={expanded ? inputId : undefined}
        disabled={review.disabled} onClick={() => toggle(key)}>{action}</button>
      {expanded && <textarea id={inputId} ref={focusComment} rows={3} maxLength={65_536}
        aria-label={`Comment for ${label}`} disabled={review.disabled} value={comment}
        onChange={event => review.onComment({ ...target, text: event.currentTarget.value })}
        onKeyDown={event => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.currentTarget.parentElement?.querySelector("button")?.focus();
          toggle(key);
        }} />}
    </div>}
  </td>;
}

function DraftMatrix({ systems, changes, layer, operation, openLink, review }: {
  systems: string[];
  changes: AshtrayChange[];
  layer: string;
  operation: Operation;
  openLink: (url: string) => void;
  review?: DraftReview;
}) {
  const [openCell, setOpenCell] = useState<string>();
  const toggle = useCallback((key: string) => setOpenCell(previous => previous === key ? undefined : key), []);
  if (systems.length === 0) return <p className="ashtray-empty">No systems in this draft.</p>;

  const byPair = new Map<string, AshtrayChange[]>();
  for (const change of changes.toSorted((left, right) => left.id - right.id)) {
    const pair = change.pair.join(":");
    const entries = byPair.get(pair) ?? [];
    entries.push(change);
    byPair.set(pair, entries);
  }

  return <table className="ashtray-matrix">
    <caption className="visually-hidden">Changes by system pair in {layer}</caption>
    <thead>
      <tr>
        <th scope="col">Systems</th>
        {systems.map(system => <th scope="col" key={system}>{system}</th>)}
      </tr>
    </thead>
    <tbody>
      {systems.map((row, rowIndex) => <tr key={row}>
        <th scope="row">{row}</th>
        {systems.map((column, columnIndex) => {
          // Ashtray pairs are unordered. Show each one where the system names appear in ascending order.
          if (rowIndex > columnIndex) return <td key={column} className="ashtray-mirrored-cell" aria-hidden="true" />;
          return <DraftCell key={column} row={row} column={column} layer={layer} operation={operation}
            entries={byPair.get(`${row}:${column}`)} openLink={openLink} review={review} openCell={openCell} toggle={toggle} />;
        })}
      </tr>)}
    </tbody>
  </table>;
}

function CiApprovalPreview({ scope, options, error, loading, onScopeChange, disabled }: {
  scope?: ManagedCiScope;
  options: ManagedCiOptions | null;
  error?: string;
  loading: boolean;
  onScopeChange: (id: string) => void;
  disabled: boolean;
}) {
  if (loading) return <output>Loading Telete workflows…</output>;
  if (error) return <p role="alert">{error}</p>;
  if (!scope || !options) return null;
  return <div className="ci-approval-settings">
    <label>Telete workflow
      <select className="settings-picker" value={scope.id} disabled={disabled}
        onChange={event => onScopeChange(event.currentTarget.value)}>
        {options.scopes.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
      </select>
    </label>
    <dl className="ci-fields">
      <dt>Repository</dt><dd>{options.repository}</dd>
      <dt>Config</dt><dd><code>{scope.config}</code></dd>
      <dt>Endpoint</dt><dd>{ciEndpointLabels[scope.endpoint]}</dd>
    </dl>
  </div>;
}

export function AshtrayDraftActions({
  threadId, review, stopThreadId, stopping, comments, canChooseAccess, permissions, permissionLabels,
  canApprove, approveAgain, onStop, onApprove, onChangeComments, onChangePermissions, ciOptions, ciError, ciLoading,
}: {
  threadId: string;
  review: RevisionControls;
  stopThreadId: string | null | undefined;
  stopping: boolean;
  comments: string;
  canChooseAccess: boolean;
  permissions: PermissionMode;
  permissionLabels: Record<PermissionMode, string>;
  canApprove: boolean;
  approveAgain: boolean;
  onStop: (threadId: string) => Promise<void>;
  onApprove: (threadId: string, scope?: ManagedCiScope) => Promise<void>;
  ciOptions: ManagedCiOptions | null;
  ciError?: string;
  ciLoading: boolean;
  onChangeComments: (threadId: string, comments: string) => void;
  onChangePermissions: (permissions: string) => void;
}) {
  const { revision } = review;
  const [scopeId, setScopeId] = useState("");
  const scope = ciOptions?.scopes.find(candidate => candidate.id === scopeId) ?? ciOptions?.scopes.at(0);
  if (review.revising) {
    return <div className="ashtray-revision-status">
      <output>{revision?.phase === "saving" ? "Saving revised draft…" :
        review.stopping ? "Stopping revision…" : "Revising draft…"}</output>
      {review.canStop && <button type="button" className="secondary-button" disabled={review.stopping}
        onClick={() => { void review.stop(); }}>Stop revision</button>}
    </div>;
  }
  if (stopThreadId) {
    return <button type="button" className="secondary-button" disabled={stopping}
      onClick={() => { void onStop(stopThreadId); }}>{stopping ? "Stopping…" : "Stop response"}</button>;
  }
  const retryingSave = revision?.canRetrySave === true;
  return <div className="ashtray-approval">
    <label className="ashtray-approval-comments">
      Approval comments (optional)
      <textarea rows={2} maxLength={65_536} disabled={!canChooseAccess} value={comments}
        onChange={event => onChangeComments(threadId, event.currentTarget.value)} />
    </label>
    <CiApprovalPreview scope={scope} options={ciOptions} error={ciError} loading={ciLoading}
      onScopeChange={setScopeId} disabled={!canChooseAccess} />
    <div className="ashtray-approval-actions">
      <select className="settings-picker" aria-label="Implementation permissions" disabled={!canChooseAccess}
        value={permissions} aria-describedby={permissions === "read-only" ? "ashtray-permissions-help" : undefined}
        onChange={event => onChangePermissions(event.currentTarget.value)}>
        {Object.entries(permissionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {review.showRevise && <button type="button" className="secondary-button" disabled={!review.canRevise}
        onClick={() => { void review.revise(); }}>{retryingSave ? "Retry saving revision" : "Revise"}</button>}
      <button type="button" className={scope ? "secondary-button" : "primary-button"} disabled={!canApprove}
        onClick={() => { void onApprove(threadId); }}>{approveAgain ? "Implement again without managed CI" : "Implementation only"}</button>
      {scope && <button type="button" className="primary-button" disabled={!canApprove}
        onClick={() => { void onApprove(threadId, scope); }}>{approveAgain ? "Approve again with CI" : "Approve with CI"}</button>}
    </div>
    {permissions === "read-only" && <p id="ashtray-permissions-help">
      Select Ask for Approval or Full Access to implement this draft.
    </p>}
    {review.commentsTooLong && <p role="alert">Cell comments can contain up to 65,536 characters in total.</p>}
    {revision?.error && <p role="alert">{revision.error}</p>}
    {revision?.phase === "interrupted" && <output>Revision stopped.</output>}
  </div>;
}

export default function AshtrayDraftView({ draft, openLink, review, children }: {
  draft: AshtrayDraft;
  openLink: (url: string) => void;
  review?: DraftReview;
  children?: ReactNode;
}) {
  const titleId = useId();
  const { layers, layerTabs, systems } = useMemo(() => {
    const sortedLayers = draft.layers.toSorted();
    return {
      layers: sortedLayers,
      layerTabs: sortedLayers.map(name => ({ value: name, label: name })),
      systems: draft.systems.toSorted(),
    };
  }, [draft.layers, draft.systems]);
  const [selectedLayer, setSelectedLayer] = useState<string>();
  const [selectedOperations, setSelectedOperations] = useState(new Map<string, Operation>());
  const layer = selectedLayer ?? layers.find(name => draft.changes.some(change => change.layer === name)) ?? layers[0];
  const { categories, changes, operation } = useMemo(() => {
    const layerChanges = draft.changes.filter(change => change.layer === layer);
    const tabs = operations.map(({ label, value }) => ({
      label, value, count: layerChanges.filter(change => change.kind === value).length,
    }));
    const selected = selectedOperations.get(layer) ?? tabs.find(category => category.count > 0)?.value ?? "addition";
    return { categories: tabs, changes: layerChanges.filter(change => change.kind === selected), operation: selected };
  }, [draft.changes, layer, selectedOperations]);
  const selectOperation = useCallback((next: Operation) => {
    setSelectedOperations(previous => new Map(previous).set(layer, next));
  }, [layer]);

  return <section className="ashtray-draft" aria-labelledby={titleId}>
    <header className="ashtray-draft-heading">
      <h1 id={titleId}>{draft.name}</h1>
      <p>Saved to Ashtray</p>
    </header>
    {children}
    <DraftTabs label="Layers" className="layer" options={layerTabs}
      value={layer} onSelect={setSelectedLayer}>
      <DraftTabs label="Change type" className="operation" options={categories} value={operation}
        focusPanel onSelect={selectOperation}>
        <DraftMatrix systems={systems} changes={changes} openLink={openLink} layer={layer} operation={operation}
          review={review} />
      </DraftTabs>
    </DraftTabs>
  </section>;
}
