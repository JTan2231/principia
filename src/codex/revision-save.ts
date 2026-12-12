import { AshtrayOutputError, saveAshtrayDraft } from "./ashtray";
import type { AshtrayChat } from "#src/shared/rpc";
import type { AshtrayDraft } from "#src/shared/ashtray";
import type { AshtrayStorage } from "./ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import { nullable } from "./protocol-fields";

interface RevisionOutput {
  readonly expected: DeepReadonly<AshtrayChat>;
  readonly threadId: string;
  readonly forkId: string;
  readonly projectId: string | null;
  readonly turnId: string;
  readonly output: string;
}
const conflict = "The source draft changed. Review the current draft before revising.";

const persistRevision = async (
  storage: AshtrayStorage | undefined,
  attempt: RevisionOutput,
): Promise<{ draft: AshtrayDraft; updated: AshtrayChat }> => {
  const { expected, threadId, forkId, output, projectId, turnId } = attempt;

  if (!storage) {
    throw new AshtrayOutputError("No revised Ashtray draft is available to save.");
  }
  if (JSON.stringify(await storage.read(threadId)) !== JSON.stringify(expected)) {
    throw new AshtrayOutputError(conflict);
  }
  // The fork ID gives the revision a distinct save path and keeps retries idempotent.
  const draft = await saveAshtrayDraft(storage.store(projectId), forkId, output);
  const updated = { ...expected, approvedDraftName: nullable(), draft, draftSource: { threadId: forkId, turnId }, projectId };
  if (!await storage.replace(threadId, expected, updated)) {
    throw new AshtrayOutputError(conflict);
  }
  return { draft, updated };
};
export { type RevisionOutput, persistRevision };
