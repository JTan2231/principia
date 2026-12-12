import type { AppState, AshtrayChat, AshtrayDraft, AshtrayRevision, ChatPage } from "./snapshots";
import { liveImplementation, recordedApproval } from "#src/shared/draft-review";
import { scope, targetOf } from "#devices/bridge";
import type { ImplementationPhase } from "#src/shared/draft-review";
import { generationFor } from "./conversation";
import { hasText } from "#src/shared/text";

interface ReviewSource {
  readonly chat?: AshtrayChat;
  readonly saved: ChatPage["draftReview"];
  readonly state: AppState;
  readonly threadId?: string;
}
interface ReviewStatus { readonly approved: boolean; readonly phase: ImplementationPhase }

const approvedPhase = ({ chat, saved, state, threadId }: ReviewSource, clientId?: string): ImplementationPhase => {
  if (!hasText(clientId)) { return "idle"; }
  const live = generationFor(state, scope(targetOf(threadId), clientId)) ?? generationFor(state, clientId);
  if (live && live.threadId === threadId) { return liveImplementation(live, chat?.permissions); }
  const attempt = saved?.implementation;
  if (saved?.draftName === chat?.draft?.name && attempt && attempt.phase !== "idle" && attempt.clientId === clientId) {
    return attempt.phase;
  }
  return "unknown";
};

const implementationStatus = (source: ReviewSource, draftName?: string): ReviewStatus => {
  if (!source.chat?.draft || source.chat.draft.name !== draftName) { return { approved: false, phase: "idle" }; }
  let approval = recordedApproval(source.chat);
  if (!approval && source.saved?.draftName === draftName) { ({ approval } = source.saved); }
  if (!approval) { return { approved: false, phase: "unknown" }; }
  if (approval.phase === "unapproved") { return { approved: false, phase: "idle" }; }
  return { approved: true, phase: approvedPhase(source, approval.clientId) };
};

interface DraftLifecycle extends ReviewStatus {
  readonly draft?: AshtrayDraft | null;
  readonly draftCanSubmit: boolean;
  readonly revision?: AshtrayRevision;
}

const draftReviewStatus = (source: ReviewSource): DraftLifecycle => {
  const { chat, state, threadId } = source;
  const revision = state.ashtrayRevisions?.[threadId ?? ""];
  if (revision?.phase === "completed") {
    const draft = revision.revisedDraft;
    return { ...implementationStatus(source, draft.name), draft, draftCanSubmit: chat?.draft?.name === draft.name, revision };
  }
  const draft = chat?.draft;
  return { ...implementationStatus(source, draft?.name), draft, draftCanSubmit: true, revision };
};

export { draftReviewStatus };
