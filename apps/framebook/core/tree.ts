import type { CaptureNode, Frame, LayerState, Point, Rect } from "./model";
import { isDefined } from "#src/shared/optional";

const resolveItem = (frame: Frame, id: string): CaptureNode => {
  const direct = frame.manifest.nodes.find((node) => node.id === id);
  if (direct) { return direct; }
  const matches = frame.manifest.nodes.filter((node) => node.sourceID === id);
  if (matches.length > 1) { throw new Error("Several items have that source identifier. Use the local item ID."); }
  if (matches.length === 0) { throw new Error(`Unknown item: ${id}`); }
  return matches[0];
};

const editable = (frame: Frame, node: CaptureNode): boolean =>
  node.layerID === node.id && frame.manifest.layers.some((layer) => layer.id === node.id);

const editableState = (frame: Frame, node: CaptureNode): LayerState => {
  const state = frame.edits.layers.find(layer => layer.id === node.id);
  if (!state || !editable(frame, node)) { throw new Error("This item has no independent image layer."); }
  return state;
};

const nodeName = (frame: Frame, node: CaptureNode): string => {
  const state = frame.edits.layers.find(layer => layer.id === node.id);
  if (state && isDefined(state.name) && state.name) { return state.name; }
  const source = node.sourceID ?? node.id;
  if (node.label && node.label !== node.id && node.label !== source) { return node.label; }
  const suffix = source.slice(source.lastIndexOf(".") + 1);
  const tail = suffix || source;
  const spaced = tail.replaceAll(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, "$<lower> $<upper>").replaceAll(/[_-]/gu, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const groupedNodes = (frame: Frame): Map<string, CaptureNode[]> => {
  const groups = new Map<string, CaptureNode[]>();
  const order = new Map(frame.edits.layers.map((layer, index) => [layer.id, index]));
  for (const node of frame.manifest.nodes) {
    const parent = node.parentID ?? "";
    const siblings = groups.get(parent) ?? [];
    siblings.push(node);
    groups.set(parent, siblings);
  }
  for (const siblings of groups.values()) {
    siblings.sort(
      (left, right) =>
        (order.get(left.layerID ?? "") ?? -1) - (order.get(right.layerID ?? "") ?? -1) ||
        left.frame.y - right.frame.y ||
        left.frame.x - right.frame.x ||
        left.id.localeCompare(right.id),
    );
  }
  return groups;
};

const orderedNodes = (frame: Frame): CaptureNode[] => {
  const groups = groupedNodes(frame);
  const stack = (groups.get("") ?? []).toReversed();
  const nodes: CaptureNode[] = [];
  let node = stack.pop();
  while (node) {
    nodes.push(node);
    for (const child of (groups.get(node.id) ?? []).toReversed()) { stack.push(child); }
    node = stack.pop();
  }
  return nodes;
};

const ancestors = (frame: Frame, node: CaptureNode): CaptureNode[] => {
  const chain: CaptureNode[] = [];
  let id = node.parentID;
  while (isDefined(id)) {
    const parentID = id;
    const parent = frame.manifest.nodes.find(candidate => candidate.id === parentID);
    if (!parent) { break; }
    chain.push(parent);
    id = parent.parentID;
  }
  return chain;
};

const effectiveOffset = (frame: Frame, layerID?: string): Point => {
  const state = frame.edits.layers.find((layer) => layer.id === layerID);
  const point = { x: state?.offsetX ?? 0, y: state?.offsetY ?? 0 };
  const node = frame.manifest.nodes.find(candidate => candidate.id === layerID);
  if (!state || !node) { return point; }
  for (const parent of ancestors(frame, node).filter(item => item.layerID === item.id)) {
    const ancestor = frame.edits.layers.find(layer => layer.id === parent.id);
    point.x += ancestor?.offsetX ?? 0;
    point.y += ancestor?.offsetY ?? 0;
  }
  return point;
};

const bounds = (frame: Frame, node: CaptureNode): Rect => {
  const offset = effectiveOffset(frame, node.layerID ?? node.id);
  return { ...node.frame, x: node.frame.x + offset.x, y: node.frame.y + offset.y };
};

const visible = (frame: Frame, node: CaptureNode): boolean => {
  const ids = new Set([node, ...ancestors(frame, node)].map((item) => item.layerID));
  return frame.edits.layers.every((state) => state.visible || !ids.has(state.id));
};

const subtree = (frame: Frame, root: CaptureNode): CaptureNode[] => {
  const inside = new Set<string>();
  const result: CaptureNode[] = [];
  for (const node of orderedNodes(frame)) {
    if (node.id === root.id || (isDefined(node.parentID) && inside.has(node.parentID))) {
      inside.add(node.id);
      result.push(node);
    }
  }
  return result;
};

export { ancestors, bounds, editable, editableState, effectiveOffset, nodeName, orderedNodes, resolveItem, subtree, visible };
