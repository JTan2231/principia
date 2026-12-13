import type { AppBridge, ChatVideo } from "#src/shared/rpc";
import { videoChunkBytes } from "#src/shared/image-limits";

const decode = (data: string): Uint8Array<ArrayBuffer> => {
  if (typeof Uint8Array.fromBase64 === "function") { return Uint8Array.fromBase64(data); }
  return Uint8Array.from(globalThis.atob(data), character => character.codePointAt(0) ?? 0);
};

const loadVideo = async (
  read: AppBridge["readVideo"], { id, size, mime }: Pick<ChatVideo, "id" | "size" | "mime">, active: () => boolean,
): Promise<Blob> => {
  const chunks: BlobPart[] = [];
  for (let offset = 0; offset < size; offset += videoChunkBytes) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Bound the number of RPC chunks in memory and stop when the player closes.
    const data = await read({ id, offset });
    if (!active()) { throw new Error("The video player closed."); }
    const bytes = decode(data);
    if (bytes.length !== Math.min(size - offset, videoChunkBytes)) { throw new Error("The video is incomplete."); }
    chunks.push(bytes);
  }
  return new Blob(chunks, { type: mime });
};

export { loadVideo };
