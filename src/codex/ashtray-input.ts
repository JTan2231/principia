import type { AshtrayConnectionComment, AshtrayDraft } from "#src/shared/ashtray";
import { maxChatImages, maxImageDataLength } from "#src/shared/image-limits";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import type { UserInput } from "./generated/v2/UserInput";
import nodePath from "node:path";

type ImageInput = Extract<UserInput, { type: "image" | "localImage" }>;

interface OriginalRequest {
  readonly original: string;
  readonly imageInputs: readonly ImageInput[];
}

const checkImageLimits = (
  images: DeepReadonly<readonly ImageInput[]>,
  message = "The saved request exceeds the attachment limit. Start a draft with fewer or smaller attachments.",
): void => {
  let encodedLength = 0;
  for (const part of images) {
    if ("url" in part) {
      encodedLength += part.url.length;
    }
  }
  if (images.length > maxChatImages || encodedLength > maxImageDataLength) {
    throw new Error(message);
  }
};

const imageInputs = (content: DeepReadonly<readonly UserInput[]>, cwd: string): ImageInput[] => {
  const inputs: ImageInput[] = [];
  for (const part of content) {
    if (part.type === "image") {
      inputs.push(part);
    } else if (part.type === "localImage") {
      inputs.push({ ...part, path: nodePath.resolve(cwd, part.path) });
    }
  }
  checkImageLimits(inputs);
  return inputs;
};

const textContent = (content: DeepReadonly<readonly UserInput[]>): string =>
  content.filter((part) => part.type === "text").map((part) => part.text).join("\n");

type RequestItem = DeepReadonly<Extract<ThreadItem, { type: "userMessage" }>>;
type DraftTurn = Readonly<{ items: readonly (RequestItem | Readonly<{ type: Exclude<ThreadItem["type"], "userMessage"> }>)[] }>;

const originalMessage = (turn: DraftTurn | undefined, clientId: string): RequestItem | undefined =>
  turn?.items.find((item): item is RequestItem => item.type === "userMessage" && item.clientId === clientId);

const originalDraftImages = (turn: DraftTurn | undefined, clientId: string, cwd: string): ImageInput[] =>
  imageInputs(originalMessage(turn, clientId)?.content ?? [], cwd);

const originalRequest = (turn: Turn | undefined, clientId: string, cwd: string): OriginalRequest => {
  const request = originalMessage(turn, clientId);
  if (!request) {
    throw new Error("Could not find the original Ashtray request.");
  }
  const images = imageInputs(request.content, cwd);
  const original = textContent(request.content);
  if (original.trim()) {
    return { imageInputs: images, original };
  }
  if (images.length > 0) {
    return { imageInputs: images, original: "Use the attached images from the original request." };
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

export { type DraftTurn, type ImageInput, type OriginalRequest, checkImageLimits, checkedConnectionComments, originalDraftImages, originalRequest };
