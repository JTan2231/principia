// These schemas describe version one package files.
// The model also checks references, image dimensions, and names.
const dialect = "https://json-schema.org/draft/2020-12/schema";

const uuidPattern = "^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$";
const assetPattern =
  String.raw`^(?!\.)(?![Ee][Xx][Pp][Oo][Rr][Tt]\.[Pp][Nn][Gg]$)[^/\\:\u0000-\u001f]+\.[Pp][Nn][Gg]$`;

const version = { const: 1 };
const text = { type: "string" };
const identifier = { minLength: 1, type: "string" };
const uuid = { pattern: uuidPattern, type: "string" };
const name = { pattern: String.raw`\S`, type: "string" };
const assetName = { pattern: assetPattern, type: "string" };
const number = { type: "number" };
const positive = { exclusiveMinimum: 0, type: "number" };
const boolean = { type: "boolean" };
const metadata = { type: "object" };

const size = {
  properties: { height: positive, width: positive },
  required: ["width", "height"],
  type: "object",
};
const point = {
  properties: { x: number, y: number },
  required: ["x", "y"],
  type: "object",
};
const rect = {
  properties: { ...point.properties, ...size.properties },
  required: [...point.required, ...size.required],
  type: "object",
};

const workspaceSchema = {
  $schema: dialect,
  properties: {
    format: { const: "framebook" },
    frames: {
      items: {
        properties: { comments: text, id: uuid, name },
        required: ["id", "name", "comments"],
        type: "object",
      },
      type: "array",
    },
    revision: uuid,
    version,
  },
  required: ["format", "version", "revision", "frames"],
  title: "Framebook workspace",
  type: "object",
} as const;

const manifestSchema = {
  $schema: dialect,
  properties: {
    backgroundImage: assetName,
    layers: {
      items: {
        properties: {
          frame: rect,
          id: identifier,
          imageName: assetName,
          imageScale: positive,
          imageSize: size,
          label: text,
        },
        required: ["id", "label", "frame", "imageName"],
        type: "object",
      },
      type: "array",
    },
    metadata,
    nodes: {
      items: {
        properties: {
          frame: rect,
          id: identifier,
          label: text,
          layerID: identifier,
          metadata,
          parentID: identifier,
          sourceFrameID: uuid,
          sourceID: identifier,
        },
        required: ["id", "label", "frame"],
        type: "object",
      },
      type: "array",
    },
    referenceImage: assetName,
    scale: positive,
    size,
    title: text,
    version,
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
  title: "Framebook frame manifest",
  type: "object",
} as const;

const editsSchema = {
  $schema: dialect,
  properties: {
    drawing: {
      properties: {
        strokes: { items: { items: point, minItems: 1, type: "array" }, type: "array" },
        visible: boolean,
      },
      required: ["visible", "strokes"],
      type: "object",
    },
    layers: {
      items: {
        properties: { id: identifier, name, offsetX: number, offsetY: number, visible: boolean },
        required: ["id", "offsetX", "offsetY", "visible"],
        type: "object",
      },
      type: "array",
    },
    version,
  },
  required: ["version", "layers"],
  title: "Framebook frame edits",
  type: "object",
} as const;

export {
  uuidPattern,
  assetPattern,
  workspaceSchema,
  manifestSchema,
  editsSchema,
};
