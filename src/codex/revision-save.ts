import { AshtrayOutputError, saveDraft } from "./ashtray";
import type { AshtrayChat } from "#src/shared/rpc";
import type { AshtrayDraft } from "#src/shared/ashtray";
import type { AshtrayStorage } from "./ashtray";
import type { RevisionAttempt } from "./revision-attempt";
import { hasText } from "#src/shared/text";
import { nullable } from "./protocol-fields";

const persistRevision = async (
  storage: AshtrayStorage | undefined,
  attempt: Readonly<Pick<RevisionAttempt, "threadId" | "draftName" | "forkId" | "output" | "turnId">>,
): Promise<{ draft: AshtrayDraft; updated: AshtrayChat }> => {
  const { threadId, draftName, forkId, output, turnId } = attempt;

  if (!storage || !hasText(forkId) || !hasText(output) || !hasText(turnId)) {
    throw new AshtrayOutputError("No revised Ashtray draft is available to save.");
  }
  const current = await storage.read(threadId);
  if (!current || current.draft?.name !== draftName) {
    throw new AshtrayOutputError("The source draft changed. Review the current draft before revising.");
  }
  // The fork ID gives the revision a distinct save path and keeps retries idempotent.
  const draft = await saveDraft(storage, forkId, output);
  const updated = { ...current, approvedDraftName: nullable(), draft, draftSource: { threadId: forkId, turnId } };
  await storage.write(threadId, updated);
  return { draft, updated };
};
export { persistRevision };
