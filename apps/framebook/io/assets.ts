import type { Frame, Manifest, Size } from "#framebook/core/model";
import { dataURL, directory, errorMessage, pixels, pngBytes, pngSize, readRegular, requireAssetName } from "./files";
import { imageFrame, validateFrame } from "#framebook/core/model";
import type { DeepReadonly } from "#src/shared/readonly";
import nodePath from "node:path";
import { verifyPNG } from "./png";

const assetList = (manifest: DeepReadonly<Manifest>): { name: string; dimensions: Size }[] => {
  const canvas = pixels(manifest.size, manifest.scale);
  const assets = [
    { dimensions: canvas, name: manifest.referenceImage },
    { dimensions: canvas, name: manifest.backgroundImage },
    ...manifest.layers.map(layer => ({
      dimensions: pixels(layer.imageSize ?? manifest.size, layer.imageScale ?? manifest.scale),
      name: layer.imageName,
    })),
  ];
  const names = new Set<string>();
  for (const { name } of assets) {
    requireAssetName(name);
    const key = name.normalize("NFC").toLowerCase();
    if (names.has(key)) { throw new Error(`Duplicate image filename: ${name}`); }
    names.add(key);
  }
  return assets;
};

const readAsset = async (root: string, name: string, dimensions: Readonly<Size>): Promise<string> => {
  const bytes = await readRegular(nodePath.join(root, name));
  try {
    await verifyPNG(bytes, dimensions);
  } catch (error) {
    throw new Error(`Cannot open ${name}. ${errorMessage(error)}`, { cause: error });
  }
  return dataURL(bytes);
};

const readAssets = async (root: string, manifest: DeepReadonly<Manifest>): Promise<Frame["images"]> => {
  await directory(root);
  const images: Frame["images"] = {};
  for (const { name, dimensions } of assetList(manifest)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Decode one image at a time to bound memory use.
    images[name] = await readAsset(root, name, dimensions);
  }
  return images;
};

const readImageFrame = async (path: string): Promise<Frame> => {
  const bytes = await readRegular(path);
  const size = pngSize(bytes);
  await verifyPNG(bytes, size);
  return imageFrame(dataURL(bytes), size.width, size.height, nodePath.basename(path, nodePath.extname(path)) || "Image");
};

const verifyAssets = async (frame: Frame): Promise<void> => {
  validateFrame(frame);
  for (const { name, dimensions } of assetList(frame.manifest)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Bound memory use while decoding image assets.
    await verifyPNG(pngBytes(frame.images[name]), dimensions);
  }
};

export { assetList, readAssets, readImageFrame, verifyAssets };
