import type {
  CaptureLayer, CaptureNode, Edits, Frame, Manifest, Point, Rect, Size, Workspace,
} from "#framebook/core/model";
import { createFrame, defaultEdits } from "#framebook/core/model";
import { directory, exists, readJSON, requireUUID } from "./files";
import type { DeepReadonly } from "#src/shared/readonly";
import nodePath from "node:path";
import { readAssets } from "./assets";

const captureVersion = 1;
type Pair = readonly [number, number];
type LegacyRect = readonly [Pair, Pair];
interface LegacyNode extends Omit<CaptureNode, "frame"> {
  frame: LegacyRect;
}
interface LegacyLayer extends Omit<CaptureLayer, "frame" | "imageSize"> {
  frame: LegacyRect;
  imageSize?: Pair | null;
}
interface LegacyManifest extends Omit<Manifest, "size" | "nodes" | "layers" | "version"> {
  version: number;
  size: Pair;
  nodes: LegacyNode[];
  layers: LegacyLayer[];
}
interface LegacyEdits extends Omit<Edits, "drawing"> {
  drawing?: { visible: boolean; strokes: Pair[][] } | null;
}
interface FrameRecord {
  id: string;
  name: string;
  comments?: string | null;
}

const point = ([x, y]: Pair): Point => ({ x, y });
const size = ([width, height]: Pair): Size => ({ height, width });
const rect = ([origin, extent]: LegacyRect): Rect => ({ ...point(origin), ...size(extent) });

const metadata = (extra: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined => {
  if (Object.keys(extra).length > 0) { return extra; }
  // oxlint-disable-next-line eslint/no-undefined -- Omit empty metadata when serializing the imported document.
  return undefined;
};

const readManifest = async (root: string): Promise<Manifest> => {
  const raw = await readJSON<LegacyManifest>(nodePath.join(root, "manifest.json"));
  const { version, title, size: extent, scale, referenceImage, backgroundImage, nodes, layers, ...extra } = raw;
  if (version !== captureVersion) { throw new Error("Unsupported capture version."); }
  return {
    backgroundImage,
    layers: layers.map(({ id, label, frame, imageName, imageSize, imageScale }: Readonly<LegacyLayer>) => {
      const layer: CaptureLayer = { frame: rect(frame), id, imageName, imageScale, label };
      if (imageSize) { layer.imageSize = size(imageSize); }
      return layer;
    }),
    metadata: metadata(extra),
    nodes: nodes.map(
      ({ id, label, frame, layerID, parentID, sourceID, sourceFrameID, ...fields }: DeepReadonly<LegacyNode>) => ({
        frame: rect(frame),
        id,
        label,
        layerID,
        metadata: metadata(fields),
        parentID,
        sourceFrameID,
        sourceID,
      }),
    ),
    referenceImage,
    scale,
    size: size(extent),
    title,
    version,
  };
};

const readEdits = async (root: string, manifest: Manifest): Promise<Edits> => {
  const path = nodePath.join(root, "edits.json");
  if (!(await exists(path))) { return defaultEdits(manifest); }
  const { drawing, version, layers } = await readJSON<LegacyEdits>(path);
  const edits: Edits = {
    layers: layers.map(({ id, offsetX, offsetY, visible, name }) => ({ id, name, offsetX, offsetY, visible })),
    version,
  };
  if (drawing) {
    edits.drawing = {
      strokes: drawing.strokes.map((stroke: readonly Pair[]) => stroke.map(pair => point(pair))),
      visible: drawing.visible,
    };
  }
  return edits;
};

const readCapture = async (root: string): Promise<Frame> => {
  await directory(root);
  const manifest = await readManifest(root);
  const edits = await readEdits(root, manifest);
  return createFrame(manifest, await readAssets(root, manifest), edits);
};

const readRecord = async (dir: string, record: Readonly<FrameRecord>): Promise<Frame> => {
  if (
    typeof record.name !== "string" ||
    !record.name.trim() ||
    typeof (record.comments ?? "") !== "string"
  ) {
    throw new Error("Invalid legacy frame record.");
  }
  const frame = await readCapture(nodePath.join(dir, `${record.id}.swiftuicanvas`));
  return { ...frame, comments: record.comments ?? "", id: record.id, name: record.name };
};

const readFrames = async (frameDir: string, records: readonly Readonly<FrameRecord>[]): Promise<Workspace> => {
  const frames: Workspace = [];
  const ids = new Set<string>();
  await directory(frameDir);
  for (const record of records) {
    requireUUID(record.id);
    if (ids.has(record.id.toLowerCase())) { throw new Error("Duplicate legacy frame UUID."); }
    ids.add(record.id.toLowerCase());
    // oxlint-disable-next-line eslint/no-await-in-loop -- Load one capture at a time in workspace order.
    frames.push(await readRecord(frameDir, record));
  }
  return frames;
};

const readLegacy = async (root: string): Promise<Workspace> => {
  await directory(root);
  const path = nodePath.join(root, "workspace.json");
  if (!(await exists(path))) { return [await readCapture(root)]; }
  const book = await readJSON<{ version: number; frames: FrameRecord[] }>(path);
  if (book.version !== captureVersion || !Array.isArray(book.frames)) {
    throw new Error("Unsupported legacy workspace.");
  }
  return readFrames(nodePath.join(root, "frames"), book.frames);
};

export { readLegacy };
