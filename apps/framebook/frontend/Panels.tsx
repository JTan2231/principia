import type { CaptureNode, Frame } from "#framebook/core/model";
import { nodeName, orderedNodes } from "#framebook/core/edit";
import { Icon } from "./controls";
import type { ItemActions } from "./item-row";
import { ItemRow } from "./item-row";
import React from "react";
import { VisibilityTool } from "./visibility-tool";

interface ListProps extends ItemActions {
  readonly frame?: Frame;
  readonly selected?: CaptureNode;
  readonly original: boolean;
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly toggleDrawing: () => void;
}

const filteredItems = (frame: Frame | undefined, filter: string): CaptureNode[] => {
  if (!frame) { return []; }
  return orderedNodes(frame).filter(node =>
    [nodeName(frame, node), node.id, node.sourceID ?? ""].some(value => value.toLocaleLowerCase().includes(filter)));
};

const emptyMessage = (filter: string, frame?: Frame): string => {
  if (filter.length > 0) { return "No matching items"; }
  if (frame) { return "No named items"; }
  return "Select a frame to see its items";
};

const drawingClass = (shown: boolean): string => {
  if (shown) { return "item drawing-row"; }
  return "item drawing-row muted-item";
};

const title = "Frame items";
const drawingLabel = "Drawings";

const ItemList = ({ frame, selected, original, query, setQuery, select, toggle, toggleDrawing, context }: ListProps): React.ReactElement => {
  const filter = query.trim().toLocaleLowerCase();
  const drawing = frame?.edits.drawing;
  const items = filteredItems(frame, filter);
  const showDrawing = Boolean(drawing) && "drawings".includes(filter);
  const count = (frame?.manifest.nodes.length ?? 0) + Number(Boolean(drawing));
  const onChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(event.currentTarget.value);
  }, [setQuery]);
  const drawingRow = drawing && showDrawing && <div className={drawingClass(drawing.visible && !original)}>
    <span className="item-content"><Icon name="pen" /><span>{drawingLabel}</span></span>
    <VisibilityTool visible={drawing.visible} name="drawings" toggle={toggleDrawing} original={original} />
  </div>;
  const list = <div className="item-list">
    {frame && <div className="list-heading" title={frame.name}>
      <Icon name="frame" size={14} />{frame.name}
    </div>}
    {drawingRow}
    {frame && items.map(node => <ItemRow key={node.id} frame={frame} node={node} original={original}
      selected={selected?.id === node.id} select={select} toggle={toggle} context={context} />)}
    {items.length === 0 && !showDrawing && <div className="side-empty">
      {filter.length > 0 && <Icon name="find" size={26} />}
      {filter.length === 0 && <Icon name="stack" size={26} />}
      <span>{emptyMessage(filter, frame)}</span>
    </div>}
  </div>;
  return <aside className="item-panel" aria-label="Frame items">
    <div className="panel-title">
      <Icon name="stack" />
      <h2>{title}</h2>
      <span className="count">{count}</span>
    </div>
    <div className="search-wrap">
      <Icon name="find" size={14} />
      <input type="search" placeholder="Find a name or identifier" aria-label="Find a name or identifier"
        value={query} onChange={onChange} />
    </div>
    {list}
  </aside>;
};

export { Inspector } from "./inspector";
export { ItemList };
