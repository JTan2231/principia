import type { CaptureNode, Frame, LayerState } from "#framebook/core/model";
import { Icon } from "./controls";
import React from "react";
import { SelectedItem } from "./selected-item";

interface InspectorProps {
  readonly frame?: Frame;
  readonly selected?: CaptureNode;
  readonly original: boolean;
  readonly select: (id: string) => void;
  readonly comments: (text: string) => void;
  readonly layerChange: (id: string, changes: Partial<LayerState>) => void;
  readonly reorder: (forward: boolean) => void;
  readonly copy: () => void;
  readonly paste: () => void;
  readonly canPaste: boolean;
}

const labels = {
  comments: "Frame comments",
  help: "Click an item on the canvas or choose one from Frame items.",
  paste: "Paste item",
  select: "Select an item",
  selectFrame: "Select a frame to inspect it",
  title: "Inspector",
};

const Inspector = (props: InspectorProps): React.ReactElement => {
  const { frame, selected, comments, canPaste, paste } = props;
  const onChange = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    comments(event.currentTarget.value);
  }, [comments]);
  return <aside className="inspector" aria-label="Inspector">
    <div className="panel-title"><Icon name="inspect" /><h2>{labels.title}</h2></div>
    {frame && <section className="inspector-section">
      <label htmlFor="frame-comments" className="field-title">{labels.comments}</label>
      <textarea id="frame-comments" value={frame.comments} onChange={onChange}
        placeholder="Add comments for the export prompt…" />
    </section>}
    {frame && selected && <SelectedItem frame={frame} selected={selected} original={props.original}
      select={props.select} layerChange={props.layerChange} reorder={props.reorder}
      copy={props.copy} paste={paste} canPaste={canPaste} />}
    {frame && !selected && <section className="inspector-empty">
      <Icon name="inspect" size={27} />
      <h3>{labels.select}</h3>
      <p>{labels.help}</p>
      <button type="button" disabled={!canPaste} onClick={paste}>{labels.paste}</button>
    </section>}
    {!frame && <div className="side-empty">
      <Icon name="inspect" size={26} />
      <span>{labels.selectFrame}</span>
    </div>}
  </aside>;
};

export { Inspector };
