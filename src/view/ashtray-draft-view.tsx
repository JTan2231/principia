import type { AshtrayDraft } from "./snapshots";
import { DraftDisplayControls } from "./draft-display-controls";
import { DraftMatrix } from "./draft-matrix";
import type { DraftReview } from "./ashtray-review";
import { DraftSlides } from "./draft-slides";
import { PanelTabs } from "./panel-tabs";
import React from "react";
import { isDefined } from "#src/shared/optional";
import { useRecordScroll } from "./use-record-scroll";

const operations = [
  { label: "Add", value: "addition" },
  { label: "Modify", value: "modification" },
  { label: "Remove", value: "removal" },
] as const;

type Operation = AshtrayDraft["changes"][number]["kind"];
interface DraftPosition {
  readonly layer: string;
  readonly slide?: number;
}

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

const useDraftPosition = (draft: AshtrayDraft, layers: readonly string[]): {
  readonly position: DraftPosition;
  readonly selectLayer: (next: string) => void;
  readonly setPosition: (next: DraftPosition) => void;
} => {
  const initialPosition = (): DraftPosition => ({
    layer: layers.find(name => draft.changes.some(change => change.layer === name)) ?? layers[0],
  });
  const [position, setPosition] = React.useState(initialPosition);
  if (layers.length > 0 && !layers.includes(position.layer)) { setPosition(initialPosition()); }
  const slides = isDefined(position.slide);
  const selectLayer = React.useCallback((next: string) => {
    if (slides) { setPosition({ layer: next, slide: 0 }); }
    else { setPosition({ layer: next }); }
  }, [slides]);
  return { position, selectLayer, setPosition };
};

const AshtrayDraftView = ({ draft, openLink, review, children }: {
  readonly draft: AshtrayDraft;
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly children?: React.ReactNode;
}): React.ReactNode => {
  const record = useRecordScroll();
  const { layers, layerTabs } = React.useMemo(() => {
    const sortedLayers = draft.layers.toSorted();
    return {
      layerTabs: sortedLayers.map(name => ({ label: name, value: name })),
      layers: sortedLayers,
    };
  }, [draft.layers]);
  const [showReferences, setShowReferences] = React.useState(false);
  const { position, selectLayer, setPosition } = useDraftPosition(draft, layers);
  const { layer, slide } = position;
  const slides = isDefined(slide);
  const { categories, changes, operation, selectOperation } = useDraftOperations(draft, layer);

  const matrix = !slides && <PanelTabs label="Change type" variant="operation" options={categories} value={operation}
    focusPanel onSelect={selectOperation} tabsBelowPanel>
    <DraftMatrix systems={draft.systems} changes={changes} layer={layer} showReferences={showReferences}
      openLink={openLink} review={review} />
  </PanelTabs>;
  const slideView = slides && <DraftSlides draft={draft} layers={layers} layer={layer} slide={slide} select={setPosition}
    showReferences={showReferences} openLink={openLink} review={review} />;
  return <section ref={record} className="ashtray-draft" aria-label={draft.name}>
    <PanelTabs label="Layers" variant="layer" options={layerTabs}
      value={layer} onSelect={selectLayer} followSelection={slides} tabsBelowPanel>
      {matrix}
      {slideView}
    </PanelTabs>
    <DraftDisplayControls layer={layer} slides={slides} select={setPosition}
      showReferences={showReferences} setShowReferences={setShowReferences} />
    {children}
  </section>;
};

export { AshtrayDraftView, type DraftPosition };
