import type { AshtrayConnectionComment, AshtrayDraft } from "#src/shared/ashtray";
import { authoredText, videoContext } from "#src/profile/video-context";
import { maxChatImages, maxImageDataLength, maxVideoBytes } from "#src/shared/image-limits";
import type { CodexServiceOptions } from "./service-types";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { UserInput } from "./generated/v2/UserInput";
import nodePath from "node:path";

type ImageInput = Extract<UserInput, { type: "image" | "localImage" }>;

interface VideoInput {
  readonly type: "video";
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly size: number;
}
type AttachmentInput = ImageInput | VideoInput;
type VideoStore = CodexServiceOptions["images"]["videos"];
type VideoEntries = DeepReadonly<ReturnType<VideoStore["entries"]>>;

interface OriginalRequest {
  readonly original: string;
  readonly attachments: readonly AttachmentInput[];
}

const checkAttachmentLimits = (
  attachments: DeepReadonly<readonly AttachmentInput[]>,
  message = "The saved request exceeds the attachment limit. Start a draft with fewer or smaller attachments.",
): void => {
  let encodedLength = 0;
  let videoBytes = 0;
  for (const part of attachments) {
    if ("url" in part) {
      encodedLength += part.url.length;
    } else if (part.type === "video") {
      videoBytes += part.size;
    }
  }
  if (attachments.length > maxChatImages || encodedLength > maxImageDataLength || videoBytes > maxVideoBytes) {
    throw new Error(message);
  }
};

const verifyVideos = async (
  videos: Pick<VideoStore, "path">, attachments: DeepReadonly<readonly AttachmentInput[]>,
): Promise<void> => {
  await Promise.all(attachments.filter(part => part.type === "video").map(async ({ id, path }) => {
    if (await videos.path(id) !== path) {
      throw new Error("The video changed. Attach it again.");
    }
  }));
};

const attachmentInputs = (content: DeepReadonly<readonly UserInput[]>, cwd: string, files: VideoEntries): AttachmentInput[] => {
  const inputs: AttachmentInput[] = [];
  for (const part of content) {
    if (part.type === "image") {
      inputs.push(part);
    } else if (part.type === "localImage") {
      inputs.push({ ...part, path: nodePath.resolve(cwd, part.path) });
    }
  }
  for (const { position, video, name, path } of files) {
    inputs.splice(position, 0, { id: video.id, name, path, size: video.size, type: "video" });
  }
  checkAttachmentLimits(inputs);
  return inputs;
};

const textContent = (content: DeepReadonly<readonly UserInput[]>): string =>
  content.filter((part) => part.type === "text").map((part) => part.text).join("\n");

type RequestItem = DeepReadonly<Extract<ThreadItem, { type: "userMessage" }>>;
type DraftTurn = Readonly<{ items: readonly (RequestItem | Readonly<{ type: Exclude<ThreadItem["type"], "userMessage"> }>)[] }>;

const originalMessage = (turn: DraftTurn | undefined, clientId: string): RequestItem | undefined =>
  turn?.items.find((item): item is RequestItem => item.type === "userMessage" && item.clientId === clientId);

interface DraftSource {
  readonly turn?: DraftTurn;
  readonly clientId: string;
  readonly threadId: string;
  readonly cwd: string;
}

const hasTurnFiles = (turn: DraftTurn, attachments: DeepReadonly<AttachmentInput[]>): boolean => {
  const files = videoContext(attachments.filter(part => part.type === "video"));
  return Boolean(files) && turn.items.some(item => item.type === "userMessage" && textContent(item.content).endsWith(files));
};

const draftInputs = async ({ turn, threadId, clientId, cwd }: DraftSource, videos: VideoStore): Promise<OriginalRequest> => {
  const content = originalMessage(turn, clientId)?.content;
  if (!content) { return { attachments: [], original: "" }; }
  const files = videos.entries(threadId, clientId);
  const attachments = attachmentInputs(content, cwd, files);
  await verifyVideos(videos, attachments);
  return { attachments, original: authoredText(textContent(content), files) };
};

const originalRequest = async (source: DraftSource, videos: VideoStore): Promise<OriginalRequest> => {
  const { attachments, original } = await draftInputs(source, videos);
  if (original.trim()) {
    return { attachments, original };
  }
  if (attachments.length > 0) {
    return { attachments, original: "Use the attachments from the original request." };
  }
  throw new Error("Could not find the original Ashtray request.");
};

const checkedText = (text: string): string => {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("Enter a comment for each selected connection.");
  }
  return trimmed;
};
const checkedConnectionComments = (
  draft: DeepReadonly<AshtrayDraft>,
  comments: DeepReadonly<readonly AshtrayConnectionComment[]>,
): AshtrayConnectionComment[] => {
  if (comments.length === 0) {
    throw new Error("Enter at least one connection comment.");
  }
  const connections = new Set(draft.changes.map(({ id }) => id));
  const commented = new Set<number>();
  return comments.map(({ connectionId, text }) => {
    if (!connections.has(connectionId)) {
      throw new Error("A comment refers to a connection outside the current draft.");
    }
    if (commented.has(connectionId)) {
      throw new Error("A draft connection has more than one comment.");
    }
    commented.add(connectionId);
    return { connectionId, text: checkedText(text) };
  });
};

export {
  type AttachmentInput, type DraftTurn, type OriginalRequest, checkAttachmentLimits,
  checkedConnectionComments, draftInputs, hasTurnFiles, originalRequest, verifyVideos,
};
