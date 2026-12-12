import {
  defaultEdits,
  newUUID,
  requireName,
  validateFrame,
  validateStroke,
  type CaptureLayer,
  type CaptureNode,
  type Frame,
  type LayerState,
  type Point,
  type Rect,
  type Size,
} from "./model";

export function resolveFrame(frames: Frame[], selector: string | number): Frame {
  if (typeof selector === "number" || /^\d+$/.test(selector)) {
    const frame = frames[Number(selector) - 1];
    if (!frame) throw new Error("No frame at position " + selector + ".");
    return frame;
  }
  const frame = frames.find((frame) => frame.id.toLowerCase() === selector.toLowerCase());
  if (!frame) throw new Error("Unknown frame UUID: " + selector);
  return frame;
}

export function addFrame(frames: Frame[], frame: Frame): void {
  validateFrame(frame);
  if (frames.some((other) => other.id.toLowerCase() === frame.id.toLowerCase())) {
    throw new Error("Frame UUID already exists in this workspace.");
  }
  frames.push(frame);
}

export function removeFrame(frames: Frame[], id: string): void {
  frames.splice(frames.indexOf(resolveFrame(frames, id)), 1);
}

export function moveFrame(frames: Frame[], id: string, position: number): void {
  if (!Number.isInteger(position) || position < 1 || position > frames.length) {
    throw new Error("Choose a frame position from 1 to " + frames.length + ".");
  }
  const frame = resolveFrame(frames, id);
  frames.splice(frames.indexOf(frame), 1);
  frames.splice(position - 1, 0, frame);
}

export function duplicateFrame(frame: Frame): Frame {
  return { ...structuredClone(frame), id: newUUID(), name: frame.name + " copy" };
}

export function renameFrame(frame: Frame, name: string): void {
  requireName(name);
  frame.name = name;
}

export function commentFrame(frame: Frame, text: string): void {
  frame.comments = text;
}

export function resolveItem(frame: Frame, id: string): CaptureNode {
  const direct = frame.manifest.nodes.find((node) => node.id === id);
  if (direct) return direct;
  const matches = frame.manifest.nodes.filter((node) => node.sourceID === id);
  if (matches.length > 1)
    throw new Error("Several items have that source identifier. Use the local item ID.");
  if (!matches.length) throw new Error("Unknown item: " + id);
  return matches[0];
}

export function editable(frame: Frame, node: CaptureNode): boolean {
  return node.layerID === node.id && frame.manifest.layers.some((layer) => layer.id === node.id);
}

function editableState(frame: Frame, node: CaptureNode): LayerState {
  const state = frame.edits.layers.find((state) => state.id === node.id);
  if (!state || !editable(frame, node)) throw new Error("This item has no independent image layer.");
  return state;
}

export function nodeName(frame: Frame, node: CaptureNode): string {
  const state = frame.edits.layers.find((state) => state.id === node.id);
  if (state?.name) return state.name;
  const source = node.sourceID ?? node.id;
  if (node.label && node.label !== node.id && node.label !== source) return node.label;
  const tail = source.split(".").at(-1) || source;
  const spaced = tail.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function orderedNodes(frame: Frame): CaptureNode[] {
  const groups = new Map<string | undefined, CaptureNode[]>();
  const order = new Map(frame.edits.layers.map((layer, index) => [layer.id, index]));
  for (const node of frame.manifest.nodes) {
    const parent = node.parentID ?? undefined;
    const siblings = groups.get(parent) ?? [];
    siblings.push(node);
    groups.set(parent, siblings);
  }
  for (const siblings of groups.values()) {
    siblings.sort(
      (a, b) =>
        (order.get(a.layerID ?? "") ?? -1) - (order.get(b.layerID ?? "") ?? -1) ||
        a.frame.y - b.frame.y ||
        a.frame.x - b.frame.x ||
        a.id.localeCompare(b.id),
    );
  }
  const stack = [...(groups.get(undefined) ?? [])].reverse();
  const nodes: CaptureNode[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    nodes.push(node);
    const children = groups.get(node.id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return nodes;
}

export function ancestors(frame: Frame, node: CaptureNode): CaptureNode[] {
  const chain: CaptureNode[] = [];
  let id = node.parentID;
  while (id) {
    const parent = frame.manifest.nodes.find((node) => node.id === id);
    if (!parent) break;
    chain.push(parent);
    id = parent.parentID;
  }
  return chain;
}

export function effectiveOffset(frame: Frame, layerID?: string): Point {
  const state = frame.edits.layers.find((layer) => layer.id === layerID);
  const point = { x: state?.offsetX ?? 0, y: state?.offsetY ?? 0 };
  const node = frame.manifest.nodes.find((node) => node.id === layerID);
  if (!state || !node) return point;
  for (const parent of ancestors(frame, node)) {
    if (parent.layerID !== parent.id) continue;
    const state = frame.edits.layers.find((layer) => layer.id === parent.id);
    point.x += state?.offsetX ?? 0;
    point.y += state?.offsetY ?? 0;
  }
  return point;
}

export function bounds(frame: Frame, node: CaptureNode): Rect {
  const offset = effectiveOffset(frame, node.layerID ?? node.id);
  return { ...node.frame, x: node.frame.x + offset.x, y: node.frame.y + offset.y };
}

export function visible(frame: Frame, node: CaptureNode): boolean {
  const ids = new Set([node, ...ancestors(frame, node)].map((item) => item.layerID));
  return frame.edits.layers.every((state) => state.visible || !ids.has(state.id));
}

function subtree(frame: Frame, root: CaptureNode): CaptureNode[] {
  const inside = new Set<string>();
  const result: CaptureNode[] = [];
  for (const node of orderedNodes(frame)) {
    if (node.id === root.id || (node.parentID && inside.has(node.parentID))) {
      inside.add(node.id);
      result.push(node);
    }
  }
  return result;
}

export function moveItem(frame: Frame, id: string, dx: number, dy: number): void {
  const state = editableState(frame, resolveItem(frame, id));
  const x = state.offsetX + dx;
  const y = state.offsetY + dy;
  if (!Number.isFinite(x) || !Number.isFinite(y))
    throw new Error("The resulting offset must be finite.");
  state.offsetX = x;
  state.offsetY = y;
}

export function setItemVisible(frame: Frame, id: string, show: boolean): void {
  editableState(frame, resolveItem(frame, id)).visible = show;
}

export function renameItem(frame: Frame, id: string, name: string): void {
  requireName(name);
  editableState(frame, resolveItem(frame, id)).name = name;
}

export function reorderItem(frame: Frame, id: string, forward: boolean): void {
  const node = resolveItem(frame, id);
  editableState(frame, node);
  const siblings = orderedNodes(frame).filter(
    (sibling) => sibling.parentID === node.parentID && editable(frame, sibling),
  );
  const next = siblings[siblings.indexOf(node) + (forward ? 1 : -1)];
  if (!next) return;
  const moving = new Set(subtree(frame, node).map((child) => child.layerID));
  const adjacent = new Set(subtree(frame, next).map((child) => child.layerID));
  const block = frame.edits.layers.filter((layer) => moving.has(layer.id));
  const remaining = frame.edits.layers.filter((layer) => !moving.has(layer.id));
  const anchor = forward
    ? remaining.findLastIndex((layer) => adjacent.has(layer.id))
    : remaining.findIndex((layer) => adjacent.has(layer.id));
  if (anchor < 0) return;
  remaining.splice(anchor + (forward ? 1 : 0), 0, ...block);
  frame.edits.layers = remaining;
}

export function addStroke(frame: Frame, points: Point[]): void {
  validateStroke(points);
  const drawing = (frame.edits.drawing ??= { visible: true, strokes: [] });
  drawing.strokes.push(points.map((point) => ({ ...point })));
  drawing.visible = true;
}

export function setDrawingVisible(frame: Frame, show: boolean): void {
  if (!frame.edits.drawing) throw new Error("This frame has no drawings.");
  frame.edits.drawing.visible = show;
}

export interface ItemClipboard {
  version: 1;
  rootID: string;
  sourceFrameID: string;
  nodes: CaptureNode[];
  layers: CaptureLayer[];
  states: LayerState[];
  images: Record<string, string>;
}

export function copyItem(frame: Frame, id: string): ItemClipboard {
  const root = resolveItem(frame, id);
  editableState(frame, root);
  const nodes = subtree(frame, root).map((node) => {
    const copy = structuredClone(node);
    // Carry capture provenance through the first copy, then keep it on later copies.
    const source = frame.manifest.metadata;
    if (source && !node.sourceID) {
      const metadata = { ...copy.metadata };
      if (typeof source.scenario === "string") metadata.sourceScenario ??= source.scenario;
      if (typeof source.captureCase === "string") metadata.sourceCaptureCase ??= source.captureCase;
      if (Object.keys(metadata).length) copy.metadata = metadata;
    }
    return copy;
  });
  nodes[0].parentID = undefined;
  const ids = new Set(nodes.map((node) => node.layerID));
  const layers = frame.manifest.layers
    .filter((layer) => ids.has(layer.id))
    .map((layer) => ({
      ...structuredClone(layer),
      imageSize: layer.imageSize ?? { ...frame.manifest.size },
      imageScale: layer.imageScale ?? frame.manifest.scale,
    }));
  const states = frame.edits.layers.filter((layer) => ids.has(layer.id)).map((layer) => ({ ...layer }));
  const rootState = states.find((state) => state.id === root.id)!;
  const offset = effectiveOffset(frame, root.id);
  Object.assign(rootState, { offsetX: offset.x, offsetY: offset.y, visible: visible(frame, root) });
  const images = Object.fromEntries(
    layers.map((layer) => [layer.imageName, frame.images[layer.imageName]]),
  );
  return { version: 1, rootID: root.id, sourceFrameID: frame.id, nodes, layers, states, images };
}

export function pasteItem(
  frame: Frame,
  item: ItemClipboard,
  offset = item.sourceFrameID === frame.id ? 12 : 0,
): string {
  if (
    item.version !== 1 ||
    !Array.isArray(item.nodes) ||
    !Array.isArray(item.layers) ||
    !Array.isArray(item.states) ||
    !item.images ||
    !Number.isFinite(offset)
  ) {
    throw new Error("The clipboard does not contain a Framebook item.");
  }
  const nodeIDs = new Map(item.nodes.map((node) => [node.id, newUUID()]));
  const layerIDs = new Map(item.layers.map((layer) => [layer.id, nodeIDs.get(layer.id) ?? newUUID()]));
  const rootID = nodeIDs.get(item.rootID);
  const root = item.nodes.find((node) => node.id === item.rootID);
  if (
    !rootID ||
    root?.layerID !== item.rootID ||
    !layerIDs.has(item.rootID) ||
    nodeIDs.size !== item.nodes.length ||
    layerIDs.size !== item.layers.length
  ) {
    throw new Error("The copied item has invalid identifiers.");
  }
  const nodes = item.nodes.map((node) => {
    if (node.id !== item.rootID && !nodeIDs.has(node.parentID ?? ""))
      throw new Error("Invalid clipboard parent.");
    if (node.layerID && !layerIDs.has(node.layerID)) throw new Error("Invalid clipboard layer.");
    return {
      ...structuredClone(node),
      id: nodeIDs.get(node.id)!,
      parentID: node.id === item.rootID ? undefined : nodeIDs.get(node.parentID!),
      layerID: node.layerID ? layerIDs.get(node.layerID) : undefined,
      sourceID: node.sourceID ?? node.id,
      sourceFrameID:
        node.sourceFrameID ??
        (node.sourceID && node.metadata?.sourceCaptureCase ? undefined : item.sourceFrameID),
    };
  });
  const images = { ...frame.images };
  const layers = item.layers.map((layer) => {
    if (!layer.imageSize || layer.imageScale == null)
      throw new Error("Missing copied image dimensions.");
    const id = layerIDs.get(layer.id)!;
    const imageName = "item-" + id + ".png";
    images[imageName] = item.images[layer.imageName];
    return { ...structuredClone(layer), id, imageName };
  });
  const states = item.states.map((state) => ({
    ...state,
    id: layerIDs.get(state.id)!,
    offsetX: state.offsetX + (state.id === item.rootID ? offset : 0),
    offsetY: state.offsetY + (state.id === item.rootID ? offset : 0),
  }));
  const manifest = {
    ...frame.manifest,
    nodes: [...frame.manifest.nodes, ...nodes],
    layers: [...frame.manifest.layers, ...layers],
  };
  const edits = { ...frame.edits, layers: [...frame.edits.layers, ...states] };
  // Check all references together before publishing a paste from the system clipboard.
  validateFrame({ ...frame, manifest, images, edits });
  Object.assign(frame, { manifest, images, edits });
  return rootID;
}

export function resetFrame(frame: Frame): void {
  const imported = new Set(
    frame.manifest.nodes.filter((node) => node.sourceID).map((node) => node.layerID),
  );
  frame.manifest.nodes = frame.manifest.nodes.filter((node) => !node.sourceID);
  frame.manifest.layers = frame.manifest.layers.filter((layer) => {
    if (!imported.has(layer.id)) return true;
    delete frame.images[layer.imageName];
    return false;
  });
  frame.edits = defaultEdits(frame.manifest);
}

export interface Composition {
  base: string;
  layers: { image: string; offset: Point; size: Size }[];
  strokes: Point[][];
}

export function composition(frame: Frame, original = false): Composition {
  const { manifest, edits, images } = frame;
  const useLayers =
    !original &&
    (manifest.nodes.some((node) => node.sourceID) ||
      edits.layers.some(
        (state, index) =>
          state.id !== manifest.layers[index].id ||
          state.offsetX !== 0 ||
          state.offsetY !== 0 ||
          !state.visible,
      ));
  const layers: Composition["layers"] = [];
  if (useLayers) {
    for (const state of edits.layers) {
      const node = manifest.nodes.find((node) => node.id === state.id);
      if (!state.visible || (node && !visible(frame, node))) continue;
      const layer = manifest.layers.find((layer) => layer.id === state.id)!;
      layers.push({
        image: images[layer.imageName],
        offset: effectiveOffset(frame, state.id),
        size: layer.imageSize ?? manifest.size,
      });
    }
  }
  return {
    base: images[useLayers ? manifest.backgroundImage : manifest.referenceImage],
    layers,
    strokes: !original && edits.drawing?.visible ? edits.drawing.strokes : [],
  };
}
