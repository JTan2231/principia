import type { CaptureNode, Frame } from "#framebook/core/model";
import { ancestors, editable, nodeName, visible } from "#framebook/core/edit";
import { Icon } from "./controls";
import React from "react";
import { VisibilityTool } from "./visibility-tool";

interface ItemActions {
  readonly select: (id: string) => void;
  readonly toggle: (id: string) => void;
  readonly context: (x: number, y: number, node: CaptureNode) => void;
}

interface RowProps extends ItemActions {
  readonly frame: Frame;
  readonly node: CaptureNode;
  readonly original: boolean;
  readonly selected: boolean;
}

const indentation = (depth: number): number => {
  const padding = 7;
  const maxDepth = 5;
  const indent = 10;
  return padding + Math.min(depth, maxDepth) * indent;
};

const rowClass = ({ selected, frame, original, node }: RowProps): string => {
  const classes = ["item"];
  if (selected) { classes.push("selected"); }
  const muted = (original && Boolean(node.sourceID)) || (!original && !visible(frame, node));
  if (muted) { classes.push("muted-item"); }
  return classes.join(" ");
};

const rowDetails = (frame: Frame, node: CaptureNode): {
  readonly icon: "stack" | "item";
  readonly localVisible: boolean;
  readonly name: string;
} => {
  const group = frame.manifest.nodes.some(candidate => candidate.parentID === node.id);
  const localVisible = frame.edits.layers.find(layer => layer.id === node.id)?.visible !== false;
  const name = nodeName(frame, node);
  if (group) { return { icon: "stack", localVisible, name }; }
  return { icon: "item", localVisible, name };
};

const ItemRow = (props: RowProps): React.ReactElement => {
  const { frame, node, original, select, toggle, context, selected } = props;
  const onSelect = React.useCallback(() => { select(node.id); }, [select, node.id]);
  const onToggle = React.useCallback(() => { toggle(node.id); }, [toggle, node.id]);
  const onContextMenu = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    select(node.id);
    context(event.clientX, event.clientY, node);
  }, [context, node, select]);
  const style = React.useMemo(() => ({ paddingLeft: indentation(ancestors(frame, node).length) }), [frame, node]);
  const info = rowDetails(frame, node);
  const label = <span className="item-label">
    <strong title={info.name}>{info.name}</strong>
    <small title={node.sourceID ?? node.id}>{node.sourceID ?? node.id}</small>
  </span>;
  const canEdit = editable(frame, node);
  return <div className={rowClass(props)} onContextMenu={onContextMenu}>
    <button type="button" className="item-content" style={style} onClick={onSelect} aria-pressed={selected}>
      <Icon name={info.icon} size={15} />
      {label}
    </button>
    {canEdit && <VisibilityTool visible={info.localVisible} name={info.name} toggle={onToggle} original={original} />}
    {!canEdit && <span className="locked" title="This item shares an image with its group">
      <Icon name="lock" size={13} />
    </span>}
  </div>;
};

export { type ItemActions, ItemRow };
