import type { Drawing, Edits, Frame, Manifest, Point, Rect, Size } from "./model";
import { assetPattern, uuidPattern } from "./schema";
import { isDefined } from "#src/shared/optional";

const requireName = (value: string): void => {
  if (typeof value !== "string" || !value.trim()) { throw new Error("Enter a nonempty name."); }
};

const uuidRE = new RegExp(uuidPattern, "u");
const assetRE = new RegExp(assetPattern, "u");

const requireUUID: (id: unknown) => asserts id is string = (id) => {
  if (typeof id !== "string" || !uuidRE.test(id)) { throw new Error("Expected a valid UUID."); }
};

const requireAssetName: (name: unknown) => asserts name is string = (name) => {
  if (typeof name !== "string" || !assetRE.test(name)) { throw new Error("Invalid PNG asset filename."); }
};

const maxSide = 16_384;
const maxArea = 100_000_000;

const pixelDimensions = (size: Size | undefined, scale: number): Size => {
  if (
    !size ||
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0 ||
    !Number.isFinite(scale) ||
    scale <= 0
  ) {
    throw new Error("Image size and scale must be finite and positive.");
  }
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  if (width < 1 || height < 1 || width > maxSide || height > maxSide || width * height > maxArea) {
    throw new Error("Image sides must be 1 to 16,384 pixels, with at most 100 million pixels.");
  }
  return { height, width };
};

const validateMetadata = (metadata: unknown): void => {
  if (isDefined(metadata) && (typeof metadata !== "object" || !metadata || Array.isArray(metadata))) {
    throw new Error("Frame and item metadata must be JSON objects.");
  }
};

const validRect = (rect: Rect | undefined): boolean =>
  isDefined(rect) && Boolean(rect) &&
    [rect.x, rect.y, rect.width, rect.height, rect.x + rect.width, rect.y + rect.height].every(
      value => Number.isFinite(value),
    ) &&
    rect.width > 0 &&
    rect.height > 0;

const uniqueIDs = (entries: readonly { readonly id: string }[]): Set<string> => {
  const ids = new Set<string>();
  for (const { id } of entries) {
    if (!id || typeof id !== "string" || ids.has(id)) { throw new Error("Each item must have a unique identifier."); }
    ids.add(id);
  }
  return ids;
};

const validateStroke = (stroke: readonly Point[]): void => {
  if (
    !Array.isArray(stroke) ||
    stroke.length === 0 ||
    stroke.some((point: Point | undefined) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))
  ) {
    throw new Error("A stroke must contain one or more finite points.");
  }
};

const supported = (version: unknown): boolean => version === 1;

const validateHeader = (frame: Frame): void => {
  const { manifest, edits } = frame;
  if (typeof frame.comments !== "string") { throw new TypeError("Frame comments must be text."); }
  if (!supported(manifest.version) || !supported(edits.version)) { throw new Error("Unsupported frame version."); }
  if (typeof manifest.title !== "string") { throw new TypeError("Frame title must be text."); }
  if (
    !Array.isArray(manifest.nodes) ||
    !Array.isArray(manifest.layers) ||
    !Array.isArray(edits.layers)
  ) {
    throw new TypeError("The frame must contain item, layer, and edit lists.");
  }
  pixelDimensions(manifest.size, manifest.scale);
};

// oxlint-disable-next-line eslint/max-statements -- Track the current chain separately from all previously checked ancestors.
const validateHierarchy = (parents: ReadonlyMap<string, string | undefined>): void => {
  const checked = new Set<string>();
  for (const id of parents.keys()) {
    const chain = new Set<string>();
    let next: string | undefined = id;
    while (isDefined(next) && !checked.has(next)) {
      if (chain.has(next)) { throw new Error("The item hierarchy contains a cycle."); }
      chain.add(next);
      next = parents.get(next);
    }
    for (const ancestor of chain) { checked.add(ancestor); }
  }
};

const validateNodes = (manifest: Manifest, nodeIDs: ReadonlySet<string>, layerIDs: ReadonlySet<string>): void => {
  const parents = new Map<string, string | undefined>();
  for (const node of manifest.nodes) {
    if (
      typeof node.label !== "string" ||
      !validRect(node.frame) ||
      (isDefined(node.parentID) && !nodeIDs.has(node.parentID)) ||
      (isDefined(node.layerID) && !layerIDs.has(node.layerID)) ||
      (isDefined(node.sourceID) && (typeof node.sourceID !== "string" || !node.sourceID))
    ) {
      throw new Error("An item has invalid bounds, identity, or references.");
    }
    validateMetadata(node.metadata);
    if (isDefined(node.sourceFrameID)) { requireUUID(node.sourceFrameID); }
    parents.set(node.id, node.parentID);
  }
  validateHierarchy(parents);
};

const assetNames = (manifest: Manifest): string[] => {
  for (const layer of manifest.layers) {
    if (typeof layer.label !== "string" || !validRect(layer.frame)) { throw new Error("Invalid image layer bounds."); }
    pixelDimensions(layer.imageSize ?? manifest.size, layer.imageScale ?? manifest.scale);
  }
  return [
    manifest.referenceImage,
    manifest.backgroundImage,
    ...manifest.layers.map((layer) => layer.imageName),
  ];
};

const validateAssets = (manifest: Manifest, images: Readonly<Frame["images"]> | undefined): void => {
  const seen = new Set<string>();
  for (const name of assetNames(manifest)) {
    requireAssetName(name);
    const key = name.normalize("NFC").toLowerCase();
    if (seen.has(key)) { throw new Error("Each image asset must have a unique filename."); }
    seen.add(key);
    if (
      !images ||
      !Object.hasOwn(images, name) ||
      typeof images[name] !== "string" ||
      !images[name].startsWith("data:image/png;base64,")
    ) { throw new Error(`Missing PNG asset: ${name}`); }
  }
};

const validateDrawing = (drawing: Drawing | null): void => {
  if (typeof drawing?.visible !== "boolean" || !Array.isArray(drawing.strokes)) {
    throw new TypeError("Invalid drawings layer.");
  }
  for (const stroke of drawing.strokes) { validateStroke(stroke); }
};

const validateEdits = (edits: Edits, layerIDs: ReadonlySet<string>): void => {
  if (uniqueIDs(edits.layers).size !== layerIDs.size) { throw new Error("Every layer must have a saved state."); }
  for (const state of edits.layers) {
    if (
      !layerIDs.has(state.id) ||
      !Number.isFinite(state.offsetX) ||
      !Number.isFinite(state.offsetY) ||
      typeof state.visible !== "boolean"
    ) { throw new Error("Invalid layer state."); }
    if (isDefined(state.name)) { requireName(state.name); }
  }
  if (isDefined(edits.drawing)) { validateDrawing(edits.drawing); }
};

const validateFrame = (frame: Frame): void => {
  const { manifest, edits, images } = frame;
  requireUUID(frame.id);
  validateMetadata(manifest.metadata);
  requireName(frame.name);
  validateHeader(frame);
  const nodeIDs = uniqueIDs(manifest.nodes);
  const layerIDs = uniqueIDs(manifest.layers);
  validateNodes(manifest, nodeIDs, layerIDs);
  validateAssets(manifest, images);
  validateEdits(edits, layerIDs);
};

export { pixelDimensions, requireAssetName, requireName, requireUUID, validateFrame, validateStroke };
