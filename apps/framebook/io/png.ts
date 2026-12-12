import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { Frame, Point, Size } from "#framebook/core/model";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { pixels, pngBytes, pngSize } from "./files";
import type { Composition } from "#framebook/core/edit";
import type { DeepReadonly } from "#src/shared/readonly";
import { composition } from "#framebook/core/edit";

const verifyPNG = async (bytes: DeepReadonly<Buffer>, dimensions: Readonly<Size>): Promise<void> => {
  const actual = pngSize(bytes);
  if (actual.width !== dimensions.width || actual.height !== dimensions.height) {
    throw new Error(`Expected a PNG measuring ${dimensions.width} × ${dimensions.height} pixels.`);
  }
  const image = await loadImage(bytes);
  if (image.width !== dimensions.width || image.height !== dimensions.height) {
    throw new Error("Could not decode the PNG at its declared dimensions.");
  }
};

const inkColor = "#ff0000";
const dotRadius = 2;
const fullTurn = Math.PI + Math.PI;
const lineWidth = 4;

const drawLine = (ctx: DeepReadonly<SKRSContext2D>, [first, ...rest]: readonly Readonly<Point>[]): void => {
  ctx.moveTo(first.x, first.y);
  for (const point of rest) { ctx.lineTo(point.x, point.y); }
  ctx.stroke();
};

const drawStroke = (ctx: DeepReadonly<SKRSContext2D>, stroke: readonly Readonly<Point>[]): void => {
  const first = stroke.at(0);
  if (!first) { return; }
  ctx.beginPath();
  if (stroke.every(point => point.x === first.x && point.y === first.y)) {
    ctx.arc(first.x, first.y, dotRadius, 0, fullTurn);
    ctx.fill();
  } else {
    drawLine(ctx, stroke);
  }
};

const renderLayers = async (
  ctx: DeepReadonly<SKRSContext2D>, layers: DeepReadonly<Composition["layers"]>,
): Promise<void> => {
  for (const layer of layers) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Decode one layer at a time in paint order.
    const image = await loadImage(pngBytes(layer.image));
    ctx.drawImage(image, layer.offset.x, layer.offset.y, layer.size.width, layer.size.height);
  }
};

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Set the stroke and fill on the active drawing context.
const renderDrawing = (ctx: SKRSContext2D, strokes: DeepReadonly<Composition["strokes"]>): void => {
  ctx.strokeStyle = inkColor;
  ctx.fillStyle = inkColor;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = lineWidth;
  for (const stroke of strokes) { drawStroke(ctx, stroke); }
};

const createSurface = async (frame: Frame, base: string): Promise<{ canvas: Canvas; ctx: SKRSContext2D }> => {
  const { size, scale } = frame.manifest;
  const dimensions = pixels(size, scale);
  const canvas = createCanvas(dimensions.width, dimensions.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(await loadImage(pngBytes(base)), 0, 0, dimensions.width, dimensions.height);
  ctx.scale(scale, scale);
  return { canvas, ctx };
};

const renderPNG = async (frame: Frame): Promise<Buffer> => {
  const { base, layers, strokes } = composition(frame);
  if (layers.length === 0 && strokes.length === 0) { return pngBytes(base); }
  const { canvas, ctx } = await createSurface(frame, base);
  await renderLayers(ctx, layers);
  renderDrawing(ctx, strokes);
  return canvas.encode("png");
};

export { renderPNG, verifyPNG };
