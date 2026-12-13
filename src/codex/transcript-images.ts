import type { ActivityMessage, ChatImage, ChatVideo, Message } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { UserInput } from "./generated/v2/UserInput";
import { authoredText } from "#src/profile/video-context";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { optional } from "./protocol-fields";

interface TranscriptImageSource {
  readonly video?: ChatVideo;
  readonly clientId?: string;
  readonly name?: string;
  readonly path?: string;
  readonly url?: string;
  readonly base64?: string;
  readonly mimeType?: string;
  readonly fileId?: string;
  readonly generated?: boolean;
}

interface TranscriptVideo {
  readonly position: number;
  readonly name: string;
  readonly path: string;
  readonly video: ChatVideo;
}

interface ProjectImage {
  readonly files: (clientId: string) => readonly TranscriptVideo[];
  readonly image: (itemId: string, index: number, source: TranscriptImageSource) => ChatImage;
}

const userSources = (content: DeepReadonly<readonly UserInput[]>, clientId?: string): TranscriptImageSource[] =>
  content.flatMap((part): TranscriptImageSource[] => {
    if (part.type === "localImage") {
      return [{ clientId, path: part.path }];
    }
    if (part.type === "image") {
      if ("url" in part) {
        return [{ clientId, url: part.url }];
      }
      return [{ clientId, fileId: part.fileId }];
    }
    return [];
  });

const resourceSource = (resource: Readonly<Record<string, unknown>>): TranscriptImageSource[] => {
  if (typeof resource.mimeType === "string" && resource.mimeType.startsWith("image/") && typeof resource.blob === "string") {
    return [{ base64: resource.blob, mimeType: resource.mimeType }];
  }
  return [];
};

const isAssistantOnly = (annotations: unknown): boolean =>
  isObject(annotations) && Array.isArray(annotations.audience) && !annotations.audience.includes("user");

const mcpSource = (part: unknown): TranscriptImageSource[] => {
  if (!isObject(part) || isAssistantOnly(part.annotations)) {
    return [];
  }
  if (part.type === "resource" && isObject(part.resource)) {
    return resourceSource(part.resource);
  }
  if (part.type !== "image") {
    return [];
  }
  if (typeof part.data === "string" && typeof part.mimeType === "string") {
    return [{ base64: part.data, mimeType: part.mimeType }];
  }
  return [{}];
};

const inlineResult = (result: string): TranscriptImageSource => {
  if (result.startsWith("data:")) {
    return { url: result };
  }
  return { base64: result };
};

type FunctionOutput = Extract<ThreadItem, { type: "functionCallOutput" }>["output"];
const functionSources = (output: DeepReadonly<FunctionOutput>): TranscriptImageSource[] => {
  if (typeof output === "string") {
    return [];
  }
  return output.flatMap((part): TranscriptImageSource[] => {
    if (part.type !== "input_image") {
      return [];
    }
    if ("image_url" in part) {
      return [{ url: part.image_url }];
    }
    return [{ fileId: part.file_id }];
  });
};

type GenerationImage = Extract<ThreadItem, { type: "imageGeneration" }>;
type ActivityStatus = ActivityMessage["activity"]["status"];
const millisecondsPerSecond = 1000;
const limitDetail = (resetsAt: number | null): string => {
  const detail = "Image generation limit reached.";
  if (typeof resetsAt === "number") {
    const date = new Date(resetsAt * millisecondsPerSecond);
    if (Number.isFinite(date.getTime())) {
      return `${detail} The limit resets at ${date.toLocaleString()}.`;
    }
  }
  return detail;
};

const generationStatus = (
  item: DeepReadonly<Pick<GenerationImage, "status" | "savedPath" | "failure">>,
  recorded: ActivityStatus,
): { status: ActivityStatus; text?: string } => {
  if (item.failure?.type === "usageLimitExceeded") {
    return { status: "failed", text: limitDetail(item.failure.resetsAt) };
  }
  if (item.failure || item.status === "failed" || item.status === "error") {
    return { status: "failed", text: "Image generation failed." };
  }
  if (item.status === "in_progress" || item.status === "inProgress") {
    return { status: "running" };
  }
  if (item.status === "completed") {
    return { status: "completed", text: item.savedPath };
  }
  return { status: recorded, text: item.savedPath };
};

type GenerationOutput = { readonly fileId: string } | { readonly result: string };
const generationSource = (item: Readonly<Pick<GenerationImage, "savedPath">> & GenerationOutput): TranscriptImageSource => {
  const source = { generated: true, name: "Generated image", path: item.savedPath };
  if ("fileId" in item) {
    return { ...source, fileId: item.fileId };
  }
  return { ...source, ...inlineResult(item.result) };
};

type DynamicOutput = Extract<ThreadItem, { type: "dynamicToolCall" }>["contentItems"];
const dynamicSources = (items: DeepReadonly<DynamicOutput>): TranscriptImageSource[] =>
  items?.filter((part) => part.type === "inputImage").map((part) => ({ url: part.imageUrl })) ?? [];

const toolSources = (item: ThreadItem): TranscriptImageSource[] => {
  if (item.type === "mcpToolCall") {
    return item.result?.content.flatMap(mcpSource) ?? [];
  }
  if (item.type === "dynamicToolCall") {
    return dynamicSources(item.contentItems);
  }
  if (item.type === "functionCallOutput") {
    return functionSources(item.output);
  }
  return [];
};

const projectSources = (
  itemId: string, sources: readonly TranscriptImageSource[], projectImage?: ProjectImage,
): Pick<Message, "images"> => {
  if (!projectImage || sources.length === 0) { return {}; }
  return { images: sources.map((source, index) => projectImage.image(itemId, index, source)) };
};

const projectItemImages = (item: ThreadItem, projectImage?: ProjectImage): Pick<Message, "images"> => {
  if (item.type === "imageGeneration") {
    return projectSources(item.id, [generationSource(item)], projectImage);
  }
  return projectSources(item.id, toolSources(item), projectImage);
};

const projectUserMessage = (
  item: DeepReadonly<Extract<ThreadItem, { type: "userMessage" }>>, projectImage?: ProjectImage,
  discussion?: Readonly<{ question: string; imageCount: number }>,
): Pick<Message, "text" | "images"> => {
  const sources = userSources(item.content, optional(item.clientId));
  let files: readonly TranscriptVideo[] = [];
  if (hasText(item.clientId) && projectImage) { files = projectImage.files(item.clientId); }
  // Only image parts occupy slots in Codex history. Restore files before limiting a discussion to its question.
  for (const { name, position, video } of files) {
    sources.splice(position, 0, { name, video });
  }
  const text = item.content.filter(part => part.type === "text").map(part => part.text).join("\n");
  return {
    text: discussion?.question ?? authoredText(text, files),
    ...projectSources(item.id, sources.slice(0, discussion?.imageCount), projectImage),
  };
};

export { type ProjectImage, type TranscriptImageSource, generationStatus, projectItemImages, projectUserMessage };
