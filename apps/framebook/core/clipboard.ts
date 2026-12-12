import type { CaptureLayer, CaptureNode, Frame, LayerState } from "./model";
import { editableState, effectiveOffset, resolveItem, subtree, visible } from "./tree";
import { newUUID, validateFrame } from "./model";
import { isDefined } from "#src/shared/optional";

interface ItemClipboard {
  version: 1;
  rootID: string;
  sourceFrameID: string;
  nodes: CaptureNode[];
  layers: CaptureLayer[];
  states: LayerState[];
  images: Record<string, string>;
}

const copyNode = ({ manifest: { metadata: source } }: Frame, node: CaptureNode): CaptureNode => {
  const copy = structuredClone(node);
  // Keep the original capture metadata when the item is copied again.
  if (source && !isDefined(node.sourceID)) {
    const metadata = { ...copy.metadata };
    if (typeof source.scenario === "string") { metadata.sourceScenario ??= source.scenario; }
    if (typeof source.captureCase === "string") { metadata.sourceCaptureCase ??= source.captureCase; }
    if (Object.keys(metadata).length > 0) { copy.metadata = metadata; }
  }
  return copy;
};

const copyStates = (frame: Frame, root: CaptureNode, ids: ReadonlySet<string | undefined>): LayerState[] => {
  const states = structuredClone(frame.edits.layers.filter(layer => ids.has(layer.id)));
  const rootState = states.find(state => state.id === root.id);
  if (!rootState) { throw new Error("This item has no independent image layer."); }
  const offset = effectiveOffset(frame, root.id);
  Object.assign(rootState, { offsetX: offset.x, offsetY: offset.y, visible: visible(frame, root) });
  return states;
};

const copyLayers = (frame: Frame, ids: ReadonlySet<string | undefined>): CaptureLayer[] => {
  const layers = structuredClone(frame.manifest.layers.filter(layer => ids.has(layer.id)));
  for (const layer of layers) {
    layer.imageScale ??= frame.manifest.scale;
    layer.imageSize ??= { ...frame.manifest.size };
  }
  return layers;
};

const copyItem = (frame: Frame, id: string): ItemClipboard => {
  const root = resolveItem(frame, id);
  editableState(frame, root);
  const nodes = subtree(frame, root).map(node => copyNode(frame, node));
  delete nodes[0].parentID;
  const ids = new Set(nodes.map(node => node.layerID));
  const layers = copyLayers(frame, ids);
  const states = copyStates(frame, root, ids);
  const images = Object.fromEntries(layers.map(layer => [layer.imageName, frame.images[layer.imageName]]));
  return { images, layers, nodes, rootID: root.id, sourceFrameID: frame.id, states, version: 1 };
};

interface Identifiers {
  readonly nodeIDs: ReadonlyMap<string, string>;
  readonly layerIDs: ReadonlyMap<string, string>;
  readonly rootID: string;
}

const identifiers = (item: ItemClipboard): Identifiers => {
  const nodeIDs = new Map(item.nodes.map(node => [node.id, newUUID()]));
  const layerIDs = new Map(item.layers.map(layer => [layer.id, nodeIDs.get(layer.id) ?? newUUID()]));
  const rootID = nodeIDs.get(item.rootID);
  const root = item.nodes.find(node => node.id === item.rootID);
  if (
    !isDefined(rootID) ||
    root?.layerID !== item.rootID ||
    !layerIDs.has(item.rootID) ||
    nodeIDs.size !== item.nodes.length ||
    layerIDs.size !== item.layers.length
  ) {
    throw new Error("The copied item has invalid identifiers.");
  }
  return { layerIDs, nodeIDs, rootID };
};

const remap = (ids: ReadonlyMap<string, string>, key: string, message = "The copied item has invalid identifiers."): string => {
  const id = ids.get(key);
  if (!isDefined(id)) { throw new Error(message); }
  return id;
};

const pasteNodes = (item: ItemClipboard, { nodeIDs, layerIDs }: Identifiers): CaptureNode[] =>
  item.nodes.map(node => {
    const copy = { ...structuredClone(node), id: remap(nodeIDs, node.id), sourceID: node.sourceID ?? node.id };
    if (!(Boolean(node.sourceID) && Boolean(node.metadata?.sourceCaptureCase))) {
      copy.sourceFrameID ??= item.sourceFrameID;
    }
    if (node.id === item.rootID) {
      delete copy.parentID;
    } else {
      copy.parentID = remap(nodeIDs, node.parentID ?? "", "Invalid clipboard parent.");
    }
    if (isDefined(node.layerID)) { copy.layerID = remap(layerIDs, node.layerID, "Invalid clipboard layer."); }
    return copy;
  });

const pasteLayers = (frame: Frame, item: ItemClipboard, { layerIDs }: Identifiers): {
  images: Frame["images"]; layers: CaptureLayer[];
} => {
  const images = { ...frame.images };
  const layers = item.layers.map(layer => {
    if (!layer.imageSize || typeof layer.imageScale !== "number") {
      throw new Error("Missing copied image dimensions.");
    }
    const id = remap(layerIDs, layer.id);
    const imageName = `item-${id}.png`;
    images[imageName] = item.images[layer.imageName];
    return { ...structuredClone(layer), id, imageName };
  });
  return { images, layers };
};

const pasteStates = (item: ItemClipboard, { layerIDs }: Identifiers, offset: number): LayerState[] =>
  item.states.map(state => {
    const copy = { ...state, id: remap(layerIDs, state.id) };
    if (state.id === item.rootID) {
      copy.offsetX += offset;
      copy.offsetY += offset;
    }
    return copy;
  });

const pasteDistance = 12;

const initialOffset = (frame: Frame, item: ItemClipboard): number => {
  if (item.sourceFrameID === frame.id) { return pasteDistance; }
  return 0;
};

const hasImages = (images: unknown): boolean => Boolean(images) && typeof images === "object";

const validateClipboard = (item: ItemClipboard, offset: number): void => {
  const version: unknown = item.version;
  if (
    version !== 1 ||
    !Array.isArray(item.nodes) ||
    !Array.isArray(item.layers) ||
    !Array.isArray(item.states) ||
    !hasImages(item.images) ||
    !Number.isFinite(offset)
  ) {
    throw new Error("The clipboard does not contain a Framebook item.");
  }
};

const pasteItem = (frame: Frame, item: ItemClipboard, offset = initialOffset(frame, item)): string => {
  validateClipboard(item, offset);
  const ids = identifiers(item);
  const nodes = pasteNodes(item, ids);
  const { images, layers } = pasteLayers(frame, item, ids);
  const states = pasteStates(item, ids, offset);
  const manifest = {
    ...frame.manifest,
    layers: [...frame.manifest.layers, ...layers],
    nodes: [...frame.manifest.nodes, ...nodes],
  };
  const edits = { ...frame.edits, layers: [...frame.edits.layers, ...states] };
  // Check all references together before publishing a paste from the system clipboard.
  validateFrame({ ...frame, edits, images, manifest });
  Object.assign(frame, { edits, images, manifest });
  return ids.rootID;
};

export { type ItemClipboard, copyItem, pasteItem };
