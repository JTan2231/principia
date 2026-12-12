const maxChatImages = 16;
const maxImageDataLength = 12_582_912;
const maxImagePixels = 32_000_000;
const imageTypes: readonly string[] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const maxVideoBytes = 104_857_600;
const videoChunkBytes = 786_432;
const videoTypes: readonly string[] = ["video/mp4", "video/quicktime", "video/x-m4v", "video/webm"];

export { imageTypes, maxChatImages, maxImageDataLength, maxImagePixels, maxVideoBytes, videoChunkBytes, videoTypes };
