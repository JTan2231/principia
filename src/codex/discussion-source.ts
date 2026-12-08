import type { DiscussedRecord, DiscussionFork } from "./draft-discussion";
import type { DraftTurn, ImageInput } from "./ashtray-input";
import { access, constants } from "node:fs/promises";
import { originalDraftImages, originalRequest } from "./ashtray-input";
import { CodexConnectionError } from "./connection-error";
import type { Options } from "./turn-options";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { ashtrayRecordLabel } from "./draft-discussion";
import { draftNameUsesThread } from "./ashtray-schema";
import { hasText } from "#src/shared/text";
import { isMissingThread } from "./rpc-error";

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

const missingSource = (type?: DiscussedRecord["type"]): string =>
  `The conversation that produced this saved ${ashtrayRecordLabel(type)} is unavailable.`;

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

interface SavedDiscussionRecord {
  readonly clientId: string;
  readonly record: DiscussedRecord;
  readonly draftSource?: Pick<DiscussionFork, "threadId" | "turnId">;
}

const readSavedDiscussionRecord = async (
  { ashtray, draftDiscussions }: SourceOptions["settings"],
  threadId: string,
): Promise<SavedDiscussionRecord> => {
  if (!draftDiscussions) {
    throw new Error("Ashtray discussions are unavailable.");
  }
  const saved = await ashtray?.read(threadId);
  if (hasText(saved?.clientId)) {
    const { clientId, draft, draftSource, observation, type } = saved;
    if (type === "ashtray-observation" && observation && draftSource) {
      return { clientId, draftSource, record: { observation, type } };
    }
    if (!type && draft) {
      return { clientId, draftSource, record: { draft } };
    }
  }
  throw new Error(`Open a saved Ashtray ${ashtrayRecordLabel(saved?.type)} before starting a discussion.`);
};

const readProducingThread = async (
  transport: SourceOptions["transport"], threadId: string, sourceId: string,
): Promise<{ thread: Thread; revisionMissing?: true }> => {
  try {
    return await transport.request("thread/read", { threadId: sourceId });
  } catch (error) {
    if (sourceId !== threadId && isMissingThread(error, sourceId)) {
      const { thread } = await transport.request("thread/read", { threadId });
      return { revisionMissing: true, thread };
    }
    throw error;
  }
};

const readDiscussionHistory = async (
  { history, transport }: SourceOptions,
  { clientId, draftSource, threadId, type }: Readonly<Pick<SavedDiscussionRecord, "clientId" | "draftSource"> & {
    threadId: string; type?: DiscussedRecord["type"];
  }>,
): Promise<{ thread: Thread; originalTurn?: Turn; producingTurn?: Turn; revisionMissing?: true }> => {
  try {
    const sourceId = draftSource?.threadId ?? threadId;
    const [{ thread, revisionMissing }, originalTurn] = await Promise.all([
      readProducingThread(transport, threadId, sourceId), history.completedDraftTurn(threadId, clientId),
    ]);
    let producingTurn = originalTurn;
    if (draftSource && (sourceId !== threadId || originalTurn?.id !== draftSource.turnId) && revisionMissing !== true) {
      producingTurn = await history.findTurn(sourceId, (turn) => turn.id === draftSource.turnId);
    }
    return { originalTurn, producingTurn, revisionMissing, thread };
  } catch (error) {
    if (draftSource && !(error instanceof CodexConnectionError)) {
      throw new Error(missingSource(type), { cause: error });
    }
    throw error;
  }
};

const discussionSource = async (options: SourceOptions, threadId: string): Promise<{
  readonly source: DiscussionSource;
  readonly record: DiscussedRecord;
}> => {
  const saved = await readSavedDiscussionRecord(options.settings, threadId);
  const { clientId, draftSource, record } = saved;
  const { thread, originalTurn, producingTurn, revisionMissing } = await readDiscussionHistory(
    options, { clientId, draftSource, threadId, type: record.type },
  );
  if (record.type !== "ashtray-observation" && (revisionMissing === true || (!draftSource && !draftNameUsesThread(record.draft.name, threadId)))) {
    const { original, imageInputs: originalImages } = originalRequest(originalTurn, clientId, thread.cwd);
    return { record, source: { original, originalImages, thread } };
  }
  if (producingTurn?.status !== "completed" || thread.id !== (draftSource?.threadId ?? threadId) || thread.ephemeral ||
    (draftSource && producingTurn.id !== draftSource.turnId)) {
    throw new Error(missingSource(record.type));
  }
  return { record, source: await forkedSource({ clientId, originalTurn, producingTurn, thread, turnId: producingTurn.id }) };
};

export { type DiscussionSource, discussionSource };
