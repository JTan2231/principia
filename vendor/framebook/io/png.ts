import { createCanvas, loadImage } from "@napi-rs/canvas";
import { composition } from "../core/edit.js";
import { type Frame, type Size } from "../core/model.js";
import { pixels, pngBytes, pngSize } from "./files.js";

export async function verifyPNG(bytes: Buffer, dimensions: Size): Promise<void> {
  const actual = pngSize(bytes);
  if (actual.width !== dimensions.width || actual.height !== dimensions.height) {
    throw new Error(`Expected a PNG measuring ${dimensions.width} × ${dimensions.height} pixels.`);
  }
  const image = await loadImage(bytes);
  if (image.width !== dimensions.width || image.height !== dimensions.height) {
    throw new Error("Could not decode the PNG at its declared dimensions.");
  }
}

export async function renderPNG(frame: Frame): Promise<Buffer> {
  const { base, layers, strokes } = composition(frame);
  if (layers.length === 0 && strokes.length === 0) return pngBytes(base);
  const { size, scale } = frame.manifest;
  const dimensions = pixels(size, scale);
  const canvas = createCanvas(dimensions.width, dimensions.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(await loadImage(pngBytes(base)), 0, 0, dimensions.width, dimensions.height);
  ctx.scale(scale, scale);
  for (const layer of layers) {
    ctx.drawImage(
      await loadImage(pngBytes(layer.image)),
      layer.offset.x,
      layer.offset.y,
      layer.size.width,
      layer.size.height,
    );
  }
  ctx.strokeStyle = ctx.fillStyle = "#ff0000";
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  for (const stroke of strokes) {
    const [first] = stroke;
    if (!first) continue;
    ctx.beginPath();
    if (stroke.every((p) => p.x === first.x && p.y === first.y)) {
      ctx.arc(first.x, first.y, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(first.x, first.y);
      for (const p of stroke.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  }
  return canvas.encode("png");
}
