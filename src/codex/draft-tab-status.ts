import type { AshtrayChat, DraftTabStatus, Generation, TurnStatus } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { AshtrayStorage } from "./ashtray";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ImplementationPhase } from "#src/shared/draft-review";
import type { TurnHistory } from "./turn-history";
import { hasText } from "#src/shared/text";
import { nullable } from "./protocol-fields";
import { readDraftReview } from "./draft-implementation";

type Phase = DraftTabStatus["phase"];
interface Source {
  readonly options: { readonly ashtray?: Readonly<Pick<AshtrayStorage, "read">> };
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "current">>;
  readonly conversation: Readonly<Pick<ConversationState, "findGeneration" | "getGeneration">>;
  readonly history: Readonly<Pick<TurnHistory, "findClientTurnStatus">>;
}

const unsavedPhases: Record<Generation["phase"] | TurnStatus, Phase> = {
  completed: "draftIncomplete",
  failed: "draftFailed",
  inProgress: "drafting",
  interrupted: "draftIncomplete",
  running: "drafting",
  saving: "saving",
  sending: "drafting",
  stopping: "drafting",
  unknown: "draftIncomplete",
};

const approvedTabPhase = (phase: ImplementationPhase): Phase => {
  if (phase === "idle" || phase === "sending") { return "approved"; }
  if (phase === "missing") { return "unknown"; }
  return phase;
};

const savedDraftStatus = async (
  source: Source,
  threadId: string,
  ashtray: DeepReadonly<AshtrayChat> & { readonly draft: { readonly name: string } },
): Promise<DraftTabStatus> => {
  const draftName = ashtray.draft.name;
  try {
    const { approval, implementation } = await readDraftReview(source, threadId, ashtray);
    if (approval.phase === "unapproved") {
      return { draftName, phase: "awaitingApproval" };
    }
    return { clientId: approval.clientId, draftName, phase: approvedTabPhase(implementation.phase) };
  } catch {
    return { draftName, phase: "unavailable" };
  }
};

const recoverUnsavedDraft = async (source: Source, threadId: string, clientId: string): Promise<DraftTabStatus> => {
  try {
    const turn = await source.history.findClientTurnStatus(threadId, clientId);
    return { phase: unsavedPhases[turn ?? "unknown"] };
  } catch {
    return { phase: "unavailable" };
  }
};

const unsavedDraftStatus = async (
  source: Source,
  threadId: string,
  ashtray: DeepReadonly<AshtrayChat>,
): Promise<DraftTabStatus> => {
  if (hasText(ashtray.error)) {
    return { phase: "draftFailed" };
  }
  if (!hasText(ashtray.clientId)) {
    return { phase: "draftIncomplete" };
  }
  const generation = source.conversation.getGeneration(ashtray.clientId);
  if (generation?.threadId === threadId) {
    if (hasText(generation.ashtray?.error)) {
      return { phase: "draftFailed" };
    }
    return { phase: unsavedPhases[generation.phase] };
  }
  return recoverUnsavedDraft(source, threadId, ashtray.clientId);
};

const readDraftTabStatus = async (source: Source, threadId: string): Promise<DraftTabStatus | null> => {
  const stored = await source.options.ashtray?.read(threadId);
  const ashtray = stored ?? source.conversation.findGeneration(threadId)?.[1].ashtray;
  if (!ashtray || ashtray.type === "ashtray-observation") {
    return nullable();
  }
  if (ashtray.draft) {
    return savedDraftStatus(source, threadId, { ...ashtray, draft: ashtray.draft });
  }
  return unsavedDraftStatus(source, threadId, ashtray);
};

export { readDraftTabStatus };
