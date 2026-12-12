import { join } from "node:path";
import {
  createFrame,
  defaultEdits,
  type CaptureLayer,
  type CaptureNode,
  type Edits,
  type Frame,
  type Manifest,
  type Point,
  type Rect,
  type Size,
  type Workspace,
} from "../core/model.js";
import { readAssets } from "./assets.js";
import { directory, exists, readJSON, requireUUID } from "./files.js";

type Pair = [number, number];
type LegacyRect = [Pair, Pair];
interface LegacyNode extends Omit<CaptureNode, "frame"> {
  frame: LegacyRect;
}
interface LegacyLayer extends Omit<CaptureLayer, "frame" | "imageSize"> {
  frame: LegacyRect;
  imageSize?: Pair;
}
interface LegacyManifest extends Omit<Manifest, "size" | "nodes" | "layers"> {
  size: Pair;
  nodes: LegacyNode[];
  layers: LegacyLayer[];
}
interface LegacyEdits extends Omit<Edits, "drawing"> {
  drawing?: { visible: boolean; strokes: Pair[][] };
}
interface FrameRecord {
  id: string;
  name: string;
  comments?: string;
}

function point([x, y]: Pair): Point {
  return { x, y };
}
function size([width, height]: Pair): Size {
  return { width, height };
}
function rect([origin, extent]: LegacyRect): Rect {
  return { ...point(origin), ...size(extent) };
}

async function readCapture(root: string): Promise<Frame> {
  await directory(root);
  const raw = await readJSON<LegacyManifest>(join(root, "manifest.json"));
  const {
    version,
    title,
    size: extent,
    scale,
    referenceImage,
    backgroundImage,
    nodes,
    layers,
    ...extra
  } = raw;
  const manifest: Manifest = {
    version,
    title,
    size: size(extent),
    scale,
    referenceImage,
    backgroundImage,
    metadata: Object.keys(extra).length ? extra : undefined,
    nodes: nodes.map(
      ({ id, label, frame, layerID, parentID, sourceID, sourceFrameID, ...metadata }) => ({
        id,
        label,
        frame: rect(frame),
        layerID,
        parentID,
        sourceID,
        sourceFrameID,
        metadata: Object.keys(metadata).length ? metadata : undefined,
      }),
    ),
    layers: layers.map(({ id, label, frame, imageName, imageSize, imageScale }) => ({
      id,
      label,
      frame: rect(frame),
      imageName,
      imageScale,
      imageSize: imageSize ? size(imageSize) : undefined,
    })),
  };
  if (manifest.version !== 1) throw new Error("Unsupported capture version.");
  let edits = defaultEdits(manifest);
  const editsPath = join(root, "edits.json");
  if (await exists(editsPath)) {
    const rawEdits = await readJSON<LegacyEdits>(editsPath);
    const { drawing } = rawEdits;
    edits = {
      version: rawEdits.version,
      layers: rawEdits.layers.map(({ id, offsetX, offsetY, visible, name }) => ({
        id,
        offsetX,
        offsetY,
        visible,
        name,
      })),
      drawing: drawing
        ? { visible: drawing.visible, strokes: drawing.strokes.map((s) => s.map(point)) }
        : undefined,
    };
  }
  return createFrame(manifest, await readAssets(root, manifest), edits);
}

export async function readLegacy(root: string): Promise<Workspace> {
  await directory(root);
  const path = join(root, "workspace.json");
  if (!(await exists(path))) return [await readCapture(root)];
  const book = await readJSON<{ version: number; frames: FrameRecord[] }>(path);
  if (book.version !== 1 || !Array.isArray(book.frames))
    throw new Error("Unsupported legacy workspace.");
  const frames: Workspace = [];
  const ids = new Set<string>();
  const frameDir = join(root, "frames");
  await directory(frameDir);
  for (const record of book.frames) {
    requireUUID(record.id);
    if (ids.has(record.id.toLowerCase())) throw new Error("Duplicate legacy frame UUID.");
    ids.add(record.id.toLowerCase());
    if (
      typeof record.name !== "string" ||
      !record.name.trim() ||
      (record.comments != null && typeof record.comments !== "string")
    )
      throw new Error("Invalid legacy frame record.");
    const frame = await readCapture(join(frameDir, record.id + ".swiftuicanvas"));
    frames.push({ ...frame, id: record.id, name: record.name, comments: record.comments ?? "" });
  }
  return frames;
}
