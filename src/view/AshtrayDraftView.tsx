import { useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { AshtrayChange, AshtrayDraft } from "../shared/ashtray";
import { Markdown } from "./Markdown";

const operations = [
  { value: "addition", label: "Add" },
  { value: "modification", label: "Modify" },
  { value: "removal", label: "Remove" },
] as const;

type Operation = AshtrayChange["kind"];

function DraftTabs<T extends string>({ label, className, options, value, onSelect, children, focusPanel }: {
  label: string;
  className: string;
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onSelect: (value: T) => void;
  children: ReactNode;
  focusPanel?: boolean;
}) {
  const id = useId();
  const selected = options.findIndex(option => option.value === value);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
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
    event.currentTarget.querySelectorAll("button")[next]?.focus();
    onSelect(options[next].value);
  }

  return <>
    <div className={`ashtray-tabs ashtray-${className}-tabs`} role="tablist" aria-label={label} onKeyDown={navigate}>
      {options.map((option, index) => <button type="button" key={option.value} role="tab"
        id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={index === selected}
        tabIndex={index === selected ? 0 : -1} onClick={() => onSelect(option.value)}>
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

function DraftMatrix({ systems, changes, label, openLink }: {
  systems: string[];
  changes: AshtrayChange[];
  label: string;
  openLink: (url: string) => void;
}) {
  if (!systems.length) return <p className="ashtray-empty">No systems in this draft.</p>;

  const byPair = new Map<string, AshtrayChange[]>();
  for (const change of changes.toSorted((a, b) => a.id - b.id)) {
    const pair = change.pair.join(":");
    const entries = byPair.get(pair) ?? [];
    entries.push(change);
    byPair.set(pair, entries);
  }

  return <table className="ashtray-matrix">
    <caption className="visually-hidden">{label}</caption>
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
          const entries = byPair.get(`${row}:${column}`);
          return <td key={column} className={row === column ? "ashtray-same-system" : undefined}>
            {entries ? <ul className="ashtray-changes">{entries.map(entry => <li key={entry.id}>
              <div className="ashtray-change-id">c{entry.id}</div>
              <Markdown text={entry.text} openLink={openLink} />
              {entry.references && <dl className="ashtray-references">
                <dt>References</dt>
                <dd><Markdown text={entry.references} openLink={openLink} lineBreaks /></dd>
              </dl>}
            </li>)}</ul> : <span className="visually-hidden">No changes</span>}
          </td>;
        })}
      </tr>)}
    </tbody>
  </table>;
}

export default function AshtrayDraftView({ draft, actions, openLink }: {
  draft: AshtrayDraft;
  actions?: ReactNode;
  openLink: (url: string) => void;
}) {
  const titleId = useId();
  const layers = draft.layers.toSorted();
  const systems = draft.systems.toSorted();
  const [selectedLayer, setSelectedLayer] = useState<string>();
  const [selectedOperations, setSelectedOperations] = useState(new Map<string, Operation>());
  const layer = selectedLayer ?? layers.find(name => draft.changes.some(change => change.layer === name)) ?? layers[0];
  const layerChanges = draft.changes.filter(change => change.layer === layer);
  const categories = operations.map(operation => ({
    ...operation,
    count: layerChanges.filter(change => change.kind === operation.value).length,
  }));
  const operation = selectedOperations.get(layer) ?? categories.find(category => category.count)?.value ?? "addition";

  return <section className="ashtray-draft" aria-labelledby={titleId}>
    <header className="ashtray-draft-heading">
      <div className="ashtray-draft-title">
        <h1 id={titleId}>{draft.name}</h1>
        <p>Saved to Ashtray</p>
      </div>
      {actions}
    </header>
    <DraftTabs label="Layers" className="layer" options={layers.map(name => ({ value: name, label: name }))}
      value={layer} onSelect={setSelectedLayer}>
      <DraftTabs label="Change type" className="operation" options={categories} value={operation}
        focusPanel onSelect={next => setSelectedOperations(previous => new Map(previous).set(layer, next))}>
        <DraftMatrix systems={systems} changes={layerChanges.filter(change => change.kind === operation)} openLink={openLink}
          label={`Changes by system pair in ${layer}`} />
      </DraftTabs>
    </DraftTabs>
  </section>;
}
