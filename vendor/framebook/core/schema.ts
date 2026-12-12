// These JSON Schema documents describe version 1 package files. The model checks
// relationships between records, image dimensions, and names across the package.
const dialect = "https://json-schema.org/draft/2020-12/schema";

export const uuidPattern = "^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$";
export const assetPattern =
  "^(?!\\.)(?![Ee][Xx][Pp][Oo][Rr][Tt]\\.[Pp][Nn][Gg]$)[^/\\\\:\\u0000-\\u001f]+\\.[Pp][Nn][Gg]$";

const version = { const: 1 };
const text = { type: "string" };
const identifier = { type: "string", minLength: 1 };
const uuid = { type: "string", pattern: uuidPattern };
const name = { type: "string", pattern: "\\S" };
const assetName = { type: "string", pattern: assetPattern };
const number = { type: "number" };
const positive = { type: "number", exclusiveMinimum: 0 };
const boolean = { type: "boolean" };
const metadata = { type: "object" };

const size = {
  type: "object",
  properties: { width: positive, height: positive },
  required: ["width", "height"],
};
const point = {
  type: "object",
  properties: { x: number, y: number },
  required: ["x", "y"],
};
const rect = {
  type: "object",
  properties: { ...point.properties, ...size.properties },
  required: [...point.required, ...size.required],
};

export const workspaceSchema = {
  $schema: dialect,
  title: "Framebook workspace",
  type: "object",
  properties: {
    format: { const: "framebook" },
    version,
    revision: uuid,
    frames: {
      type: "array",
      items: {
        type: "object",
        properties: { id: uuid, name, comments: text },
        required: ["id", "name", "comments"],
      },
    },
  },
  required: ["format", "version", "revision", "frames"],
} as const;

export const manifestSchema = {
  $schema: dialect,
  title: "Framebook frame manifest",
  type: "object",
  properties: {
    version,
    title: text,
    size,
    scale: positive,
    referenceImage: assetName,
    backgroundImage: assetName,
    metadata,
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: identifier,
          label: text,
          frame: rect,
          parentID: identifier,
          layerID: identifier,
          sourceID: identifier,
          sourceFrameID: uuid,
          metadata,
        },
        required: ["id", "label", "frame"],
      },
    },
    layers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: identifier,
          label: text,
          frame: rect,
          imageName: assetName,
          imageSize: size,
          imageScale: positive,
        },
        required: ["id", "label", "frame", "imageName"],
      },
    },
  },
  required: [
    "version",
    "title",
    "size",
    "scale",
    "referenceImage",
    "backgroundImage",
    "nodes",
    "layers",
  ],
} as const;

export const editsSchema = {
  $schema: dialect,
  title: "Framebook frame edits",
  type: "object",
  properties: {
    version,
    layers: {
      type: "array",
      items: {
        type: "object",
        properties: { id: identifier, offsetX: number, offsetY: number, visible: boolean, name },
        required: ["id", "offsetX", "offsetY", "visible"],
      },
    },
    drawing: {
      type: "object",
      properties: {
        visible: boolean,
        strokes: { type: "array", items: { type: "array", minItems: 1, items: point } },
      },
      required: ["visible", "strokes"],
    },
  },
  required: ["version", "layers"],
} as const;
