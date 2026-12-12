import { pixelDimensions, requireName, validateFrame } from "./validation";
import { newUUID } from "./uuid";

interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}
interface Rect extends Point, Size {}

interface CaptureNode {
  id: string;
  label: string;
  frame: Rect;
  parentID?: string;
  layerID?: string;
  sourceID?: string;
  sourceFrameID?: string;
  metadata?: Record<string, unknown>;
}

interface CaptureLayer {
  id: string;
  label: string;
  frame: Rect;
  imageName: string;
  imageSize?: Size;
  imageScale?: number;
}

interface Manifest {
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

interface LayerState {
  id: string;
  offsetX: number;
  offsetY: number;
  visible: boolean;
  name?: string;
}
interface Drawing {
  visible: boolean;
  strokes: Point[][];
}
interface Edits {
  version: 1;
  layers: LayerState[];
  drawing?: Drawing;
}

interface Frame {
  id: string;
  name: string;
  comments: string;
  manifest: Manifest;
  edits: Edits;
  /** The file boundary turns these data URLs into regular PNG files. */
  images: Record<string, string>;
}

type Workspace = Frame[];

// oxlint-disable-next-line eslint/sort-keys -- Keep the serialized order for dirty checks after resetting an existing workspace.
const defaultEdits = (manifest: Manifest): Edits => ({
  version: 1,
  layers: manifest.layers.map(({ id }) => ({ id, offsetX: 0, offsetY: 0, visible: true })),
});

const createFrame = (
  manifest: Manifest,
  images: Readonly<Frame["images"]>,
  edits = defaultEdits(manifest),
): Frame => {
  const frame = {
    comments: "",
    edits,
    id: newUUID(),
    images,
    manifest,
    name: manifest.title.trim() || "Frame",
  };
  validateFrame(frame);
  return frame;
};

const baseManifest = (width: number, height: number, name: string): Manifest => {
  requireName(name);
  const size = { height, width };
  pixelDimensions(size, 1);
  if (!Number.isInteger(width) || !Number.isInteger(height)) { throw new TypeError("Enter whole pixel dimensions."); }
  return {
    backgroundImage: "background.png",
    layers: [],
    nodes: [],
    referenceImage: "reference.png",
    scale: 1,
    size,
    title: name,
    version: 1,
  };
};

// oxlint-disable-next-line eslint/max-params -- Preserve the image importer signature.
const imageFrame = (image: string, width: number, height: number, name = "Image"): Frame => {
  const manifest = baseManifest(width, height, name);
  return createFrame(manifest, { "background.png": image, "reference.png": image });
};

export {
  type CaptureLayer, type CaptureNode, type Drawing, type Edits, type Frame, type LayerState,
  type Manifest, type Point, type Rect, type Size, type Workspace,
  defaultEdits,
  createFrame,
  imageFrame,
};
export { newUUID } from "./uuid";
export { pixelDimensions, requireAssetName, requireName, requireUUID, validateFrame, validateStroke } from "./validation";
