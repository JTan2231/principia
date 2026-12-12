import type { CaptureNode, Frame, LayerState, Rect } from "#framebook/core/model";
import { bounds, editable, nodeName } from "#framebook/core/edit";
import { CommitField } from "./controls";
import { LayerControls } from "./layer-controls";
import React from "react";
import { digits } from "./coordinates";

interface SelectionProps {
  readonly frame: Frame;
  readonly selected: CaptureNode;
  readonly original: boolean;
  readonly select: (id: string) => void;
  readonly layerChange: (id: string, changes: Partial<LayerState>) => void;
  readonly reorder: (forward: boolean) => void;
  readonly copy: () => void;
  readonly paste: () => void;
  readonly canPaste: boolean;
}

const geometry = (rect: Rect): string =>
  `(${digits(rect.x)}, ${digits(rect.y)}) · ${digits(rect.width)} × ${digits(rect.height)} pt`;

const labels = {
  copy: "Copy item",
  name: "Name",
  parent: "Select containing group",
  paste: "Paste item",
  shared: "This item shares an image with its group.",
  title: "Selected item",
};

const SelectedItem = ({ frame, selected, original, select, layerChange, reorder, copy, paste, canPaste }: SelectionProps): React.ReactElement => {
  const state = frame.edits.layers.find(layer => layer.id === selected.id && editable(frame, selected));
  const { id, parentID } = selected;
  const rename = React.useCallback((name: string) => { layerChange(id, { name }); }, [id, layerChange]);
  const selectParent = React.useCallback(() => {
    if (typeof parentID === "string") { select(parentID); }
  }, [parentID, select]);
  let rect = selected.frame;
  if (!original) { rect = bounds(frame, selected); }
  return <section className="inspector-section">
    <h3>{labels.title}</h3>
    <label className="field">
      <span>{labels.name}</span>
      <CommitField value={nodeName(frame, selected)} label="Item name" disabled={!state || original} onCommit={rename} />
    </label>
    <div className="source-id" title={selected.sourceID ?? id}>{selected.sourceID ?? id}</div>
    <div className="geometry">{geometry(rect)}</div>
    {Boolean(parentID) && <button type="button" className="text-action" onClick={selectParent}>{labels.parent}</button>}
    {state && <LayerControls frame={frame} selected={selected} state={state} original={original}
      layerChange={layerChange} reorder={reorder} />}
    {!state && <p className="note">{labels.shared}</p>}
    <div className="pair spaced">
      <button type="button" disabled={original || !state} onClick={copy}>{labels.copy}</button>
      <button type="button" disabled={!canPaste} onClick={paste}>{labels.paste}</button>
    </div>
  </section>;
};

export { SelectedItem };
