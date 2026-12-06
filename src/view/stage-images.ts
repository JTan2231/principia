import { imageTypes, maxChatImages, maxImageDataLength } from "#src/shared/image-limits";
import type { AppBridge } from "#src/shared/rpc";
import type { MessageDraft } from "./message-draft";

type ImageFile = Readonly<Pick<File, "name" | "type" | "size" | "slice">>;

const bytesPerGroup = 3;
const charactersPerGroup = 4;

const validateFiles = (draft: MessageDraft, files: readonly ImageFile[]): void => {
  if ((draft.images?.length ?? 0) + files.length > maxChatImages) {
    throw new Error(`Attach at most ${String(maxChatImages)} images per message.`);
  }
  let encodedLength = (draft.images ?? []).reduce((total, image) => total + (image.encodedLength ?? 0), 0);
  for (const file of files) {
    if (file.size === 0 || !imageTypes.includes(file.type)) {
      throw new Error(`Choose a PNG, JPEG, WebP, or GIF image. Could not attach ${file.name}.`);
    }
    encodedLength += `data:${file.type};base64,`.length + Math.ceil(file.size / bytesPerGroup) * charactersPerGroup;
  }
  if (encodedLength > maxImageDataLength) { throw new Error("Choose smaller images. The encoded message image limit is 12 MiB."); }
};

// oxlint-disable-next-line promise/avoid-new -- FileReader delivers the data URL through DOM events.
const dataUrlFor = async (file: ImageFile): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  const fail = (): void => { reject(new Error(`Could not read ${file.name}.`)); };
  reader.addEventListener("load", () => {
    if (typeof reader.result === "string") { resolve(reader.result); }
    else { fail(); }
  }, { once: true });
  reader.addEventListener("error", fail, { once: true });
  reader.addEventListener("abort", fail, { once: true });
  reader.readAsDataURL(file.slice(0, file.size, file.type));
});

const stageImages = async (bridge: Pick<AppBridge, "stageImage">, draft: MessageDraft, files: readonly ImageFile[]): Promise<NonNullable<MessageDraft["images"]>> => {
  validateFiles(draft, files);
  const images = [];
  for (const file of files) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Read one image at a time to bound memory use and preserve selection order.
    const dataUrl = await dataUrlFor(file);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Stage each source before reading the next file.
    images.push(await bridge.stageImage({ dataUrl, name: file.name }));
  }
  return images;
};

export { type ImageFile, stageImages };
