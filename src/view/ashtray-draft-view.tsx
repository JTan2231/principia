import type { AshtrayDraft } from "./snapshots";
import { DraftMatrix } from "./draft-matrix";
import type { DraftReview } from "./ashtray-review";
import { DraftTabs } from "./draft-tabs";
import React from "react";
import { labels } from "./labels";

const operations = [
  { label: "Add", value: "addition" },
  { label: "Modify", value: "modification" },
  { label: "Remove", value: "removal" },
] as const;

type Operation = AshtrayDraft["changes"][number]["kind"];

const useDraftOperations = (draft: AshtrayDraft, layer: string): {
  readonly categories: readonly { readonly label: string; readonly count: number; readonly value: Operation }[];
  readonly changes: AshtrayDraft["changes"];
  readonly operation: Operation;
  readonly selectOperation: (next: Operation) => void;
} => {
  const [selectedOperations, setSelectedOperations] = React.useState<ReadonlyMap<string, Operation>>(new Map());
  const { categories, changes, operation } = React.useMemo(() => {
    const layerChanges = draft.changes.filter(change => change.layer === layer);
    const tabs = operations.map(({ label, value }) => ({
      count: layerChanges.filter(change => change.kind === value).length, label, value,
    }));
    const selected = selectedOperations.get(layer) ?? tabs.find((category: { readonly count: number; }) => category.count > 0)?.value ?? "addition";
    return { categories: tabs, changes: layerChanges.filter(change => change.kind === selected), operation: selected };
  }, [draft.changes, layer, selectedOperations]);
  const selectOperation = React.useCallback((next: Operation) => {
    setSelectedOperations(previous => new Map(previous).set(layer, next));
  }, [layer]);

  return { categories, changes, operation, selectOperation };
};

const AshtrayDraftView = ({ draft, openLink, review, children }: {
  readonly draft: AshtrayDraft;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly children?: React.ReactNode;
}): React.ReactNode => {
  const titleId = React.useId();
  const { layers, layerTabs, systems } = React.useMemo(() => {
    const sortedLayers = draft.layers.toSorted();
    return {
      layerTabs: sortedLayers.map(name => ({ label: name, value: name })),
      layers: sortedLayers,
      systems: draft.systems.toSorted(),
    };
  }, [draft.layers, draft.systems]);
  const [showReferences, setShowReferences] = React.useState(false);
  const [selectedLayer, setSelectedLayer] = React.useState<string>();
  const layer = selectedLayer ?? layers.find(name => draft.changes.some(change => change.layer === name)) ?? layers[0];
  const { categories, changes, operation, selectOperation } = useDraftOperations(draft, layer);
  const toggleReferences = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setShowReferences(event.currentTarget.checked);
  }, []);

  const matrix = <DraftMatrix systems={systems} changes={changes} layer={layer} showReferences={showReferences}
    openLink={openLink} review={review} />;
  const overview = <div className="ashtray-draft-overview">
    <header className="ashtray-draft-heading">
      <h1 id={titleId}>{draft.name}</h1>
      <p>{labels.savedToAshtray}</p>
    </header>
    {children}
  </div>;
  return <section className="ashtray-draft" aria-labelledby={titleId}>
    {overview}
    <label className="ashtray-reference-toggle">
      <input type="checkbox" role="switch" aria-checked={showReferences} checked={showReferences} onChange={toggleReferences} />
      {labels.showReferences}
    </label>
    <DraftTabs label="Layers" variant="layer" options={layerTabs}
      value={layer} onSelect={setSelectedLayer}>
      <DraftTabs label="Change type" variant="operation" options={categories} value={operation}
        focusPanel onSelect={selectOperation}>
        {matrix}
      </DraftTabs>
    </DraftTabs>
  </section>;
};

export { AshtrayDraftView };
