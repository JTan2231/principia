import { maxChatImages, maxImageDataLength } from "#src/shared/image-limits";
import type { DeepReadonly } from "#src/shared/readonly";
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
  message = "The saved request exceeds the attachment limit. Start a draft with fewer or smaller images.",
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

const originalRequest = (turn: Turn | undefined, clientId: string, cwd: string): OriginalRequest => {
  const request = turn?.items.find((item) => item.type === "userMessage" && item.clientId === clientId);
  if (request?.type !== "userMessage") {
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

export { type ImageInput, type OriginalRequest, checkImageLimits, originalRequest };
