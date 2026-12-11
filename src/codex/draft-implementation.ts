import type { AshtrayChat, PermissionMode } from "#src/shared/rpc";
import type { DraftReviewState, ImplementationPhase } from "#src/shared/draft-review";
import { canReviewDraft, implementationPhase, liveImplementation } from "#src/shared/draft-review";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TurnHistory } from "./turn-history";
import { hasText } from "#src/shared/text";

interface ReviewSource {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "current">>;
  readonly conversation: Readonly<Pick<ConversationState, "getGeneration">>;
  readonly history: Readonly<Pick<TurnHistory, "findClientTurnStatus">>;
}

const readAttemptPhase = async (
  source: ReviewSource,
  threadId: string,
  { clientId, permissions }: Readonly<{ clientId: string; permissions?: PermissionMode }>,
): Promise<Exclude<ImplementationPhase, "idle">> => {
  const live = source.conversation.getGeneration(clientId);
  if (live?.threadId === threadId) { return liveImplementation(live, permissions); }
  try {
    const status = await source.history.findClientTurnStatus(threadId, clientId);
    if (status) { return implementationPhase(status, permissions); }
    return "missing";
  } catch {
    return "unknown";
  }
};

const readDraftReview = async (source: ReviewSource, threadId: string, chat: DeepReadonly<AshtrayChat>): Promise<DraftReviewState> => {
  if (!chat.draft) { throw new Error("This chat has no saved Ashtray draft."); }
  const draftName = chat.draft.name;
  const approval = await source.ashtrayApprovals.current(threadId, chat);
  if (approval.phase === "unapproved" || !hasText(approval.clientId)) {
    return { approval, draftName, implementation: { phase: "idle" } };
  }
  const { clientId } = approval;
  const phase = await readAttemptPhase(source, threadId, { clientId, permissions: chat.permissions });
  return { approval, draftName, implementation: { clientId, phase } };
};

const requireDraftReview = async (source: ReviewSource, threadId: string, chat: DeepReadonly<AshtrayChat>): Promise<void> => {
  const { implementation } = await readDraftReview(source, threadId, chat);
  if (canReviewDraft(implementation.phase)) { return; }
  if (implementation.phase === "completed") { throw new Error("This draft already has a completed implementation run."); }
  if (implementation.phase === "unknown") { throw new Error("Reconnect to check the implementation outcome."); }
  throw new Error("This Ashtray draft is already being implemented.");
};

export { readDraftReview, requireDraftReview };
