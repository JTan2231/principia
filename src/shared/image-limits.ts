const maxChatImages = 16;
const maxImageDataLength = 12_582_912;
const maxImagePixels = 32_000_000;
const imageTypes: readonly string[] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const maxVideoBytes = 104_857_600;
const videoChunkBytes = 786_432;
const videoExtensions: ReadonlyMap<string, string> = new Map([
  ["mp4", "video/mp4"], ["mov", "video/quicktime"], ["m4v", "video/x-m4v"], ["webm", "video/webm"],
]);
const videoTypes: readonly string[] = [...videoExtensions.values()];

const bytesPerGroup = 3;
const charactersPerGroup = 4;
const encodedImageLength = (mime: string, size: number): number =>
  `data:${mime};base64,`.length + Math.ceil(size / bytesPerGroup) * charactersPerGroup;

export { encodedImageLength, imageTypes, maxChatImages, maxImageDataLength, maxImagePixels, maxVideoBytes, videoChunkBytes, videoExtensions, videoTypes };
