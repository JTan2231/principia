import { assetPattern, uuidPattern } from "./schema";

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Point, Size {}

export interface CaptureNode {
  id: string;
  label: string;
  frame: Rect;
  parentID?: string;
  layerID?: string;
  sourceID?: string;
  sourceFrameID?: string;
  metadata?: Record<string, unknown>;
}

export interface CaptureLayer {
  id: string;
  label: string;
  frame: Rect;
  imageName: string;
  imageSize?: Size;
  imageScale?: number;
}

export interface Manifest {
  version: 1;
  title: string;
  size: Size;
  scale: number;
  nodes: CaptureNode[];
  layers: CaptureLayer[];
  referenceImage: string;
  backgroundImage: string;
  metadata?: Record<string, unknown>;
}

export interface LayerState {
  id: string;
  offsetX: number;
  offsetY: number;
  visible: boolean;
  name?: string;
}
export interface Drawing {
  visible: boolean;
  strokes: Point[][];
}
export interface Edits {
  version: 1;
  layers: LayerState[];
  drawing?: Drawing;
}

export interface Frame {
  id: string;
  name: string;
  comments: string;
  manifest: Manifest;
  edits: Edits;
  /** The file boundary turns these data URLs into regular PNG files. */
  images: Record<string, string>;
}

export type Workspace = Frame[];

export function defaultEdits(manifest: Manifest): Edits {
  return {
    version: 1,
    layers: manifest.layers.map(({ id }) => ({ id, offsetX: 0, offsetY: 0, visible: true })),
  };
}

export function requireName(value: string): void {
  if (typeof value !== "string" || !value.trim()) throw new Error("Enter a nonempty name.");
}

const uuidRE = new RegExp(uuidPattern);
const assetRE = new RegExp(assetPattern);

/** WebKit serves the editor through a custom scheme. getRandomValues also
 * works in contexts where WebKit omits the secure-context randomUUID method. */
export function newUUID(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
    "-",
  );
}

export function requireUUID(id: unknown): asserts id is string {
  if (typeof id !== "string" || !uuidRE.test(id)) throw new Error("Expected a valid UUID.");
}

export function requireAssetName(name: unknown): asserts name is string {
  if (typeof name !== "string" || !assetRE.test(name)) throw new Error("Invalid PNG asset filename.");
}

export function pixelDimensions(size: Size, scale: number): Size {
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
  const w = Math.round(size.width * scale);
  const h = Math.round(size.height * scale);
  if (w < 1 || h < 1 || w > 16384 || h > 16384 || w * h > 100_000_000) {
    throw new Error("Image sides must be 1 to 16,384 pixels, with at most 100 million pixels.");
  }
  return { width: w, height: h };
}

function validateMetadata(metadata: unknown): void {
  if (metadata !== undefined && (!metadata || typeof metadata !== "object" || Array.isArray(metadata))) {
    throw new Error("Frame and item metadata must be JSON objects.");
  }
}

function validRect(rect: Rect): boolean {
  return (
    !!rect &&
    [rect.x, rect.y, rect.width, rect.height, rect.x + rect.width, rect.y + rect.height].every(
      Number.isFinite,
    ) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function uniqueIDs(entries: { id: string }[]): Set<string> {
  const ids = new Set<string>();
  for (const { id } of entries) {
    if (!id || typeof id !== "string" || ids.has(id))
      throw new Error("Each item must have a unique identifier.");
    ids.add(id);
  }
  return ids;
}

export function validateStroke(stroke: Point[]): void {
  if (
    !Array.isArray(stroke) ||
    !stroke.length ||
    stroke.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))
  ) {
    throw new Error("A stroke must contain one or more finite points.");
  }
}

export function validateFrame(frame: Frame): void {
  const { manifest, edits, images } = frame;
  requireUUID(frame.id);
  validateMetadata(manifest.metadata);
  requireName(frame.name);
  if (typeof frame.comments !== "string") throw new Error("Frame comments must be text.");
  if (manifest.version !== 1 || edits.version !== 1) throw new Error("Unsupported frame version.");
  if (typeof manifest.title !== "string") throw new Error("Frame title must be text.");
  if (
    !Array.isArray(manifest.nodes) ||
    !Array.isArray(manifest.layers) ||
    !Array.isArray(edits.layers)
  ) {
    throw new Error("The frame must contain item, layer, and edit lists.");
  }
  pixelDimensions(manifest.size, manifest.scale);
  const nodeIDs = uniqueIDs(manifest.nodes);
  const layerIDs = uniqueIDs(manifest.layers);
  const parents = new Map<string, string | undefined>();
  for (const node of manifest.nodes) {
    if (
      typeof node.label !== "string" ||
      !validRect(node.frame) ||
      (node.parentID !== undefined && !nodeIDs.has(node.parentID)) ||
      (node.layerID !== undefined && !layerIDs.has(node.layerID)) ||
      (node.sourceID !== undefined && (typeof node.sourceID !== "string" || !node.sourceID))
    ) {
      throw new Error("An item has invalid bounds, identity, or references.");
    }
    validateMetadata(node.metadata);
    if (node.sourceFrameID !== undefined) requireUUID(node.sourceFrameID);
    parents.set(node.id, node.parentID);
  }
  const checked = new Set<string>();
  for (const node of manifest.nodes) {
    const chain = new Set<string>();
    let next: string | undefined = node.id;
    while (next && !checked.has(next)) {
      if (chain.has(next)) throw new Error("The item hierarchy contains a cycle.");
      chain.add(next);
      next = parents.get(next);
    }
    for (const id of chain) checked.add(id);
  }
  for (const layer of manifest.layers) {
    if (typeof layer.label !== "string" || !validRect(layer.frame))
      throw new Error("Invalid image layer bounds.");
    pixelDimensions(layer.imageSize ?? manifest.size, layer.imageScale ?? manifest.scale);
  }
  const assetNames = [
    manifest.referenceImage,
    manifest.backgroundImage,
    ...manifest.layers.map((layer) => layer.imageName),
  ];
  const seen = new Set<string>();
  for (const name of assetNames) {
    requireAssetName(name);
    const key = name.normalize("NFC").toLowerCase();
    if (seen.has(key)) throw new Error("Each image asset must have a unique filename.");
    seen.add(key);
    if (
      !images ||
      !Object.hasOwn(images, name) ||
      typeof images[name] !== "string" ||
      !images[name].startsWith("data:image/png;base64,")
    )
      throw new Error("Missing PNG asset: " + name);
  }
  if (uniqueIDs(edits.layers).size !== layerIDs.size)
    throw new Error("Every layer must have a saved state.");
  for (const state of edits.layers) {
    if (
      !layerIDs.has(state.id) ||
      !Number.isFinite(state.offsetX) ||
      !Number.isFinite(state.offsetY) ||
      typeof state.visible !== "boolean"
    )
      throw new Error("Invalid layer state.");
    if (state.name !== undefined) requireName(state.name);
  }
  if (edits.drawing !== undefined) {
    if (!edits.drawing) throw new Error("Invalid drawings layer.");
    if (typeof edits.drawing.visible !== "boolean" || !Array.isArray(edits.drawing.strokes)) {
      throw new Error("Invalid drawings layer.");
    }
    for (const stroke of edits.drawing.strokes) validateStroke(stroke);
  }
}

export function createFrame(
  manifest: Manifest,
  images: Frame["images"],
  edits = defaultEdits(manifest),
): Frame {
  const frame = {
    id: newUUID(),
    name: manifest.title.trim() || "Frame",
    comments: "",
    manifest,
    images,
    edits,
  };
  validateFrame(frame);
  return frame;
}

function baseManifest(width: number, height: number, name: string): Manifest {
  requireName(name);
  const size = { width, height };
  pixelDimensions(size, 1);
  if (!Number.isInteger(width) || !Number.isInteger(height))
    throw new Error("Enter whole pixel dimensions.");
  return {
    version: 1,
    title: name,
    size,
    scale: 1,
    nodes: [],
    layers: [],
    referenceImage: "reference.png",
    backgroundImage: "background.png",
  };
}

export function imageFrame(image: string, width: number, height: number, name = "Image"): Frame {
  const manifest = baseManifest(width, height, name);
  return createFrame(manifest, { "reference.png": image, "background.png": image });
}
