import type { AppBridge, ChatImage } from "#src/shared/rpc";
import { dataUrlFor, validateFiles, videoMime } from "./attachment-file";
import type { AttachmentFile } from "./attachment-file";
import type { MessageDraft } from "./message-draft";
import { videoChunkBytes } from "#src/shared/image-limits";
import { videoFrames } from "./video-frames";

type StageBridge = Pick<AppBridge, "stageImage" | "beginVideo" | "appendVideo" | "finishVideo" | "releaseVideo">;
interface StageOptions {
  readonly bridge: StageBridge;
  readonly progress: (message: string) => void;
}

const percent = 100;
const afterComma = 1;
const firstFile = 1;

const copyVideo = async ({ bridge, progress }: StageOptions, id: string, file: AttachmentFile): Promise<void> => {
  for (let offset = 0; offset < file.size; offset += videoChunkBytes) {
    progress(`Copying ${file.name} · ${String(Math.floor(offset * percent / file.size))}%`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Keep only one chunk in flight.
    const data = await dataUrlFor(file, offset, offset + videoChunkBytes);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Main accepts contiguous chunks in order.
    await bridge.appendVideo({ base64: data.slice(data.indexOf(",") + afterComma), id, offset });
  }
};

const stageVideo = async (options: StageOptions, file: AttachmentFile, mime: string): Promise<ChatImage> => {
  const { bridge } = options;
  const { name, size } = file;
  const frames = await videoFrames(URL.createObjectURL(file.slice(0, size, mime)), name);
  const id = await bridge.beginVideo({ mime, name, size });
  try {
    await copyVideo(options, id, file);
    return await bridge.finishVideo({ ...frames, id });
  } catch (error) {
    await Promise.allSettled([bridge.releaseVideo({ id })]);
    throw error;
  }
};

const stageFile = async (options: StageOptions, file: AttachmentFile): Promise<ChatImage> => {
  const mime = videoMime(file);
  if (mime) { return stageVideo(options, file, mime); }
  return options.bridge.stageImage({ dataUrl: await dataUrlFor(file), name: file.name });
};

const releaseVideos = async (bridge: StageBridge, images: readonly ChatImage[]): Promise<void> => {
  await Promise.allSettled(images.flatMap(({ video }) => {
    if (video) { return [bridge.releaseVideo({ id: video.id })]; }
    return [];
  }));
};

const stageImages = async (
  options: StageOptions, draft: MessageDraft, files: readonly AttachmentFile[],
): Promise<readonly ChatImage[]> => {
  validateFiles(draft.images ?? [], files);
  const images: ChatImage[] = [];
  try {
    for (const file of files) {
      options.progress(`Preparing file ${String(images.length + firstFile)} of ${String(files.length)}…`);
      // oxlint-disable-next-line eslint/no-await-in-loop -- Stage one file at a time to preserve selection order and bound memory use.
      images.push(await stageFile(options, file));
    }
    validateFiles([...draft.images ?? [], ...images], []);
    return images;
  } catch (error) {
    await releaseVideos(options.bridge, images);
    throw error;
  }
};

export { releaseVideos, stageImages };
