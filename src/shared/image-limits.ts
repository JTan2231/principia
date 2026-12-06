const maxChatImages = 16;
const maxImageDataLength = 12_582_912;
const maxImagePixels = 32_000_000;
const imageTypes: readonly string[] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export { imageTypes, maxChatImages, maxImageDataLength, maxImagePixels };
