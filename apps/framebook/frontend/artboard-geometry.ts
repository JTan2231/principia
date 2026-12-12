import type { CaptureNode, Frame, Point, Rect } from "#framebook/core/model";
import { bounds, editable, visible } from "#framebook/core/edit";

interface ArtboardProps {
  readonly frame: Frame;
  readonly index: number;
  readonly zoom: number;
  readonly selected: boolean;
  readonly selectedID: string | null;
  readonly pen: boolean;
  readonly original: boolean;
  readonly outlines: boolean;
  readonly select: (id?: string | null) => void;
  readonly rename: (name: string) => void;
  readonly move: (id: string, delta: Point) => void;
  readonly draw: (points: readonly Point[]) => void;
  readonly reorder: (id: string, after: boolean) => void;
  readonly actions: (x: number, y: number) => void;
  readonly context: (x: number, y: number, node?: CaptureNode) => void;
}

interface Drag {
  readonly start: Point;
  readonly id?: string;
  readonly points?: readonly Point[];
  readonly delta: Point;
}

const within = (rect: Rect, point: Point): boolean =>
  point.x >= rect.x && point.y >= rect.y && point.x <= rect.x + rect.width && point.y <= rect.y + rect.height;

const isVisible = ({ original, frame }: ArtboardProps, node: CaptureNode): boolean => {
  if (original) { return (node.sourceID ?? "").length === 0; }
  return visible(frame, node);
};

const nodeRect = (frame: Frame, node: CaptureNode, original: boolean): Rect => {
  if (original) { return node.frame; }
  return bounds(frame, node);
};

const contains = (props: ArtboardProps, node: CaptureNode, point: Point): boolean =>
  isVisible(props, node) && within(nodeRect(props.frame, node, props.original), point);

const selectedNode = ({ frame, selected, selectedID }: ArtboardProps): CaptureNode | undefined =>
  frame.manifest.nodes.find(node => selected && node.id === selectedID);

const hit = (props: ArtboardProps, point: Point): CaptureNode | undefined => {
  const { frame } = props;
  const stack = new Map(frame.edits.layers.map((layer, index) => [layer.id, index]));
  const background = -1;
  return frame.manifest.nodes.filter(node => contains(props, node, point)).toSorted((left, right) => {
    const rank = (stack.get(right.layerID ?? "") ?? background) - (stack.get(left.layerID ?? "") ?? background);
    return rank || left.frame.width * left.frame.height - right.frame.width * right.frame.height;
  }).at(0);
};

const dragTarget = (props: ArtboardProps, point: Point): CaptureNode | undefined => {
  const current = selectedNode(props);
  if (current && editable(props.frame, current) && contains(props, current, point)) { return current; }
  return hit(props, point);
};

const previewFrame = (frame: Frame, drag: Drag | null): Frame => {
  if (typeof drag?.id !== "string" || (drag.delta.x === 0 && drag.delta.y === 0)) { return frame; }
  const layers = frame.edits.layers.map(layer => {
    if (layer.id !== drag.id) { return layer; }
    return { ...layer, offsetX: layer.offsetX + drag.delta.x, offsetY: layer.offsetY + drag.delta.y };
  });
  return { ...frame, edits: { ...frame.edits, layers } };
};

export { type ArtboardProps, type Drag, dragTarget, hit, isVisible, nodeRect, previewFrame, selectedNode };
