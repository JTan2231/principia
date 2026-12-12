import type { CaptureNode, Frame, LayerState, Point, Size, Workspace } from "./model";
import { defaultEdits, newUUID, requireName, validateFrame, validateStroke } from "./model";
import { editable, editableState, effectiveOffset, orderedNodes, resolveItem, subtree, visible } from "./tree";
import { isDefined } from "#src/shared/optional";

const frameAt = (frames: readonly Frame[], position: number): Frame | undefined => frames[position - 1];

const resolveFrame = (frames: readonly Frame[], selector: string | number): Frame => {
  if (typeof selector === "number" || /^\d+$/u.test(selector)) {
    const frame = frameAt(frames, Number(selector));
    if (!frame) { throw new Error(`No frame at position ${selector}.`); }
    return frame;
  }
  const frame = frames.find(candidate => candidate.id.toLowerCase() === selector.toLowerCase());
  if (!frame) { throw new Error(`Unknown frame UUID: ${selector}`); }
  return frame;
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Edit the workspace array in place.
const addFrame = (frames: Workspace, frame: Frame): void => {
  validateFrame(frame);
  if (frames.some((other) => other.id.toLowerCase() === frame.id.toLowerCase())) {
    throw new Error("Frame UUID already exists in this workspace.");
  }
  frames.push(frame);
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Edit the workspace array in place.
const removeFrame = (frames: Workspace, id: string): void => {
  frames.splice(frames.indexOf(resolveFrame(frames, id)), 1);
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Edit the workspace array in place.
const moveFrame = (frames: Workspace, id: string, position: number): void => {
  if (!Number.isInteger(position) || position < 1 || position > frames.length) {
    throw new Error(`Choose a frame position from 1 to ${frames.length}.`);
  }
  const frame = resolveFrame(frames, id);
  frames.splice(frames.indexOf(frame), 1);
  frames.splice(position - 1, 0, frame);
};

const duplicateFrame = (frame: Frame): Frame => (
  { ...structuredClone(frame), id: newUUID(), name: `${frame.name} copy` }
);

const renameFrame = (frame: Frame, name: string): void => {
  requireName(name);
  frame.name = name;
};

const commentFrame = (frame: Frame, text: string): void => {
  frame.comments = text;
};

// oxlint-disable-next-line eslint/max-params -- The editor supplies a separate delta for each axis.
const moveItem = (frame: Frame, id: string, dx: number, dy: number): void => {
  const state = editableState(frame, resolveItem(frame, id));
  const x = state.offsetX + dx;
  const y = state.offsetY + dy;
  if (!Number.isFinite(x) || !Number.isFinite(y)) { throw new TypeError("The resulting offset must be finite."); }
  state.offsetX = x;
  state.offsetY = y;
};

const setItemVisible = (frame: Frame, id: string, show: boolean): void => {
  editableState(frame, resolveItem(frame, id)).visible = show;
};

const renameItem = (frame: Frame, id: string, name: string): void => {
  requireName(name);
  editableState(frame, resolveItem(frame, id)).name = name;
};

const adjacentSibling = (frame: Frame, node: CaptureNode, forward: boolean): CaptureNode | undefined => {
  const siblings = orderedNodes(frame).filter(
    sibling => sibling.parentID === node.parentID && editable(frame, sibling),
  );
  const index = siblings.indexOf(node);
  if (forward) { return siblings[index + 1]; }
  return siblings[index - 1];
};

const insertionIndex = (
  remaining: readonly LayerState[], adjacent: ReadonlySet<string | undefined>, forward: boolean,
): number => {
  if (!forward) { return remaining.findIndex(layer => adjacent.has(layer.id)); }
  const anchor = remaining.findLastIndex(layer => adjacent.has(layer.id));
  if (anchor === -1) { return anchor; }
  return anchor + 1;
};

const moveBlock = (
  frame: Frame,
  moving: ReadonlySet<string | undefined>,
  destination: (remaining: readonly LayerState[]) => number,
): void => {
  const block = frame.edits.layers.filter(layer => moving.has(layer.id));
  const remaining = frame.edits.layers.filter(layer => !moving.has(layer.id));
  const index = destination(remaining);
  if (index >= 0) {
    remaining.splice(index, 0, ...block);
    frame.edits.layers = remaining;
  }
};

const reorderItem = (frame: Frame, id: string, forward: boolean): void => {
  const node = resolveItem(frame, id);
  editableState(frame, node);
  const next = adjacentSibling(frame, node, forward);
  if (!next) { return; }
  const moving = new Set(subtree(frame, node).map(child => child.layerID));
  const adjacent = new Set(subtree(frame, next).map(child => child.layerID));
  moveBlock(frame, moving, remaining => insertionIndex(remaining, adjacent, forward));
};

const addStroke = (frame: Frame, points: readonly Point[]): void => {
  validateStroke(points);
  frame.edits.drawing ??= { strokes: [], visible: true };
  const { drawing } = frame.edits;
  drawing.strokes.push(points.map((point) => ({ ...point })));
  drawing.visible = true;
};

const setDrawingVisible = (frame: Frame, show: boolean): void => {
  if (!frame.edits.drawing) { throw new Error("This frame has no drawings."); }
  frame.edits.drawing.visible = show;
};

const resetFrame = (frame: Frame): void => {
  const imported = new Set(
    frame.manifest.nodes.filter((node) => isDefined(node.sourceID)).map((node) => node.layerID),
  );
  frame.manifest.nodes = frame.manifest.nodes.filter((node) => !isDefined(node.sourceID));
  frame.manifest.layers = frame.manifest.layers.filter((layer) => {
    if (!imported.has(layer.id)) { return true; }
    Reflect.deleteProperty(frame.images, layer.imageName);
    return false;
  });
  frame.edits = defaultEdits(frame.manifest);
};

interface Composition {
  base: string;
  layers: { image: string; offset: Point; size: Size }[];
  strokes: Point[][];
}

const visibleLayers = (frame: Frame): Composition["layers"] => {
  const { manifest, edits, images } = frame;
  const layers: Composition["layers"] = [];
  for (const state of edits.layers) {
    const node = manifest.nodes.find(candidate => candidate.id === state.id);
    if (state.visible && (!node || visible(frame, node))) {
      const layer = manifest.layers.find(candidate => candidate.id === state.id);
      if (!layer) { throw new Error("Invalid layer state."); }
      layers.push({
        image: images[layer.imageName],
        offset: effectiveOffset(frame, state.id),
        size: layer.imageSize ?? manifest.size,
      });
    }
  }
  return layers;
};

const composition = (frame: Frame, original = false): Composition => {
  const { manifest, edits, images } = frame;
  const useLayers =
    !original &&
    (manifest.nodes.some((node) => isDefined(node.sourceID)) ||
      edits.layers.some(
        (state, index) =>
          state.id !== manifest.layers[index].id ||
          state.offsetX !== 0 ||
          state.offsetY !== 0 ||
          !state.visible,
      ));
  const result: Composition = { base: images[manifest.referenceImage], layers: [], strokes: [] };
  if (useLayers) {
    result.base = images[manifest.backgroundImage];
    result.layers = visibleLayers(frame);
  }
  if (!original && edits.drawing?.visible === true) { result.strokes = edits.drawing.strokes; }
  return result;
};

export {
  type Composition, addFrame, addStroke, commentFrame, composition, duplicateFrame, moveFrame, moveItem,
  removeFrame, renameFrame, renameItem, reorderItem, resetFrame, resolveFrame, setDrawingVisible, setItemVisible,
};
export { type ItemClipboard, copyItem, pasteItem } from "./clipboard";
export { ancestors, bounds, editable, effectiveOffset, nodeName, orderedNodes, resolveItem, visible } from "./tree";
