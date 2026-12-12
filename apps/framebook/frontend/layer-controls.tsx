import type { CaptureNode, Frame, LayerState } from "#framebook/core/model";
import { ancestors, editable, nodeName, orderedNodes } from "#framebook/core/edit";
import { CommitField } from "./controls";
import React from "react";
import { digits } from "./coordinates";

interface LayerProps {
  readonly frame: Frame;
  readonly selected: CaptureNode;
  readonly state: LayerState;
  readonly original: boolean;
  readonly layerChange: (id: string, changes: Partial<LayerState>) => void;
  readonly reorder: (forward: boolean) => void;
}

const labels = { back: "Back", front: "Front", offset: "Item offset", visible: "Visible", x: "X", y: "Y" };

const useLayerActions = ({ selected, layerChange, reorder }: LayerProps): {
  readonly back: () => void;
  readonly front: () => void;
  readonly offsetX: (text: string) => void;
  readonly offsetY: (text: string) => void;
  readonly visibility: (event: React.ChangeEvent<HTMLInputElement>) => void;
} => {
  const { id } = selected;
  const offsetX = React.useCallback((text: string) => { layerChange(id, { offsetX: Number(text) }); }, [id, layerChange]);
  const offsetY = React.useCallback((text: string) => { layerChange(id, { offsetY: Number(text) }); }, [id, layerChange]);
  const visibility = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    layerChange(id, { visible: event.currentTarget.checked });
  }, [id, layerChange]);
  const back = React.useCallback(() => { reorder(false); }, [reorder]);
  const front = React.useCallback(() => { reorder(true); }, [reorder]);
  return { back, front, offsetX, offsetY, visibility };
};

const LayerControls = (props: LayerProps): React.ReactElement => {
  const { frame, selected, state, original } = props;
  const { back, front, offsetX, offsetY, visibility } = useLayerActions(props);
  const hiddenBy = ancestors(frame, selected).find(node =>
    frame.edits.layers.some(layer => layer.id === node.layerID && !layer.visible));
  const siblings = orderedNodes(frame).filter(node => node.parentID === selected.parentID && editable(frame, node));
  const index = siblings.findIndex(node => node.id === selected.id);
  const coordinates = <div className="coordinate-row">
    <label><span>{labels.x}</span>
      <CommitField label="X offset" numeric value={digits(state.offsetX)} disabled={original} onCommit={offsetX} />
    </label>
    <label><span>{labels.y}</span>
      <CommitField label="Y offset" numeric value={digits(state.offsetY)} disabled={original} onCommit={offsetY} />
    </label>
  </div>;
  const step = 1;
  return <>
    <h3 className="spaced">{labels.offset}</h3>
    {coordinates}
    <label className="visibility">
      <span>{labels.visible}</span>
      <input type="checkbox" checked={state.visible} disabled={original} onChange={visibility} />
    </label>
    {hiddenBy && <p className="note">{`Hidden by ${nodeName(frame, hiddenBy)}`}</p>}
    <div className="pair">
      <button type="button" disabled={original || index <= 0} onClick={back}>{labels.back}</button>
      <button type="button" disabled={original || index === -step || index === siblings.length - step} onClick={front}>
        {labels.front}
      </button>
    </div>
  </>;
};

export { LayerControls };
