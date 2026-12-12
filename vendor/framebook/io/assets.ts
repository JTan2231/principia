import { join } from "node:path";
import type { Frame, Manifest, Size } from "../core/model.js";
import { dataURL, directory, pixels, readRegular, requireAssetName } from "./files.js";
import { verifyPNG } from "./png.js";

export function assetList(manifest: Manifest): { name: string; dimensions: Size }[] {
  const canvas = pixels(manifest.size, manifest.scale);
  const assets = [
    { name: manifest.referenceImage, dimensions: canvas },
    { name: manifest.backgroundImage, dimensions: canvas },
    ...manifest.layers.map((layer) => ({
      name: layer.imageName,
      dimensions: pixels(layer.imageSize ?? manifest.size, layer.imageScale ?? manifest.scale),
    })),
  ];
  const names = new Set<string>();
  for (const { name } of assets) {
    requireAssetName(name);
    const key = name.normalize("NFC").toLowerCase();
    if (names.has(key)) throw new Error(`Duplicate image filename: ${name}`);
    names.add(key);
  }
  return assets;
}

export async function readAssets(root: string, manifest: Manifest): Promise<Frame["images"]> {
  await directory(root);
  const images: Frame["images"] = {};
  for (const { name, dimensions } of assetList(manifest)) {
    const bytes = await readRegular(join(root, name));
    try {
      await verifyPNG(bytes, dimensions);
    } catch (error) {
      throw new Error(`Cannot open ${name}. ${error instanceof Error ? error.message : error}`);
    }
    images[name] = dataURL(bytes);
  }
  return images;
}
