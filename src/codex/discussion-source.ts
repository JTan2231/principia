import type { DraftTurn, ImageInput } from "./ashtray-input";
import { access, constants } from "node:fs/promises";
import { originalDraftImages, originalRequest } from "./ashtray-input";
import type { AshtrayDraft } from "#src/shared/ashtray";
import { CodexConnectionError } from "./connection-error";
import type { DiscussionFork } from "./draft-discussion";
import type { Options } from "./turn-options";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { draftNameUsesThread } from "./ashtray-schema";
import { hasText } from "#src/shared/text";

type DiscussionThread = Readonly<Pick<Thread, "cwd" | "id" | "model" | "projectId" | "reasoningEffort">>;

interface DiscussionSource {
  readonly thread: DiscussionThread;
  readonly fork?: DiscussionFork;
  readonly original?: string;
  readonly originalImages: readonly ImageInput[];
  readonly inheritedImages?: boolean;
}

interface SourceOptions {
  readonly settings: Pick<Options["settings"], "ashtray" | "draftDiscussions">;
  readonly history: Readonly<Pick<Options["history"], "completedDraftTurn" | "findTurn">>;
  readonly transport: Readonly<Pick<Options["transport"], "request">>;
}

const missingDraftSource = "The conversation that produced this saved draft is unavailable.";

const compacted = (turn?: DraftTurn): boolean => turn?.items.some((item) => item.type === "contextCompaction") === true;

const hasTurnImages = (turn: DraftTurn): boolean => turn.items.some((item) =>
  item.type === "userMessage" && item.content.some((part) => part.type === "image" || part.type === "localImage"),
);

const availableImage = async (image: Readonly<ImageInput>): Promise<boolean> => {
  if (image.type === "image") {
    return ("url" in image && hasText(image.url)) || ("fileId" in image && hasText(image.fileId));
  }
  try {
    await access(image.path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};

const forkedSource = async ({
  clientId,
  originalTurn,
  producingTurn,
  thread,
  turnId,
}: Readonly<{ clientId: string; originalTurn?: DraftTurn; producingTurn: DraftTurn; thread: DiscussionThread; turnId: string }>): Promise<DiscussionSource> => {
  const images = originalDraftImages(originalTurn, clientId, thread.cwd);
  const restore = compacted(producingTurn) || (compacted(originalTurn) && !hasTurnImages(producingTurn));
  let originalImages: readonly ImageInput[] = [];
  if (restore) {
    const available = await Promise.all(images.map(async (image: Readonly<ImageInput>) => availableImage(image)));
    originalImages = images.filter((_image: Readonly<ImageInput>, index) => available[index]);
  }
  return {
    fork: { cwd: thread.cwd, threadId: thread.id, turnId },
    inheritedImages: images.length > 0 && !restore,
    originalImages,
    thread,
  };
};

interface SavedDiscussionDraft {
  readonly clientId: string;
  readonly draft: AshtrayDraft;
  readonly draftSource?: Pick<DiscussionFork, "threadId" | "turnId">;
}

const readSavedDiscussionDraft = async (
  { ashtray, draftDiscussions }: SourceOptions["settings"],
  threadId: string,
): Promise<SavedDiscussionDraft> => {
  if (!draftDiscussions) {
    throw new Error("Draft discussions are unavailable.");
  }
  const saved = await ashtray?.read(threadId);
  if (!saved?.draft || !hasText(saved.clientId)) {
    throw new Error("Open a saved Ashtray draft before starting a discussion.");
  }
  return { clientId: saved.clientId, draft: saved.draft, draftSource: saved.draftSource };
};

const readDiscussionHistory = async (
  { history, transport }: SourceOptions,
  { clientId, draftSource, threadId }: Readonly<Pick<SavedDiscussionDraft, "clientId" | "draftSource"> & { threadId: string }>,
): Promise<{ thread: Thread; originalTurn?: Turn; producingTurn?: Turn }> => {
  const sourceId = draftSource?.threadId ?? threadId;
  const original = history.completedDraftTurn(threadId, clientId);
  let producing = original;
  if (draftSource && sourceId !== threadId) {
    producing = history.findTurn(sourceId, (turn) => turn.id === draftSource.turnId);
  }
  const [{ thread }, originalTurn, producingTurn] = await Promise.all([
    transport.request("thread/read", { threadId: sourceId }),
    original,
    producing,
  ]).catch((error: unknown) => {
    if (draftSource && !(error instanceof CodexConnectionError)) {
      throw new Error(missingDraftSource, { cause: error });
    }
    throw error;
  });
  return { originalTurn, producingTurn, thread };
};

const discussionSource = async (options: SourceOptions, threadId: string): Promise<{
  readonly source: DiscussionSource;
  readonly draft: AshtrayDraft;
}> => {
  const { clientId, draft, draftSource } = await readSavedDiscussionDraft(options.settings, threadId);
  const { thread, originalTurn, producingTurn } = await readDiscussionHistory(options, { clientId, draftSource, threadId });
  if (!draftSource && !draftNameUsesThread(draft.name, threadId)) {
    const { original, imageInputs: originalImages } = originalRequest(originalTurn, clientId, thread.cwd);
    return { draft, source: { original, originalImages, thread } };
  }
  if (producingTurn?.status !== "completed" || thread.id !== (draftSource?.threadId ?? threadId) || thread.ephemeral ||
    (draftSource && producingTurn.id !== draftSource.turnId)) {
    throw new Error(missingDraftSource);
  }
  return { draft, source: await forkedSource({ clientId, originalTurn, producingTurn, thread, turnId: producingTurn.id }) };
};

export { type DiscussionSource, discussionSource };
