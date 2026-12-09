import type { AshtrayChat, DraftTabStatus, Generation, PermissionMode, TurnStatus } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { AshtrayStorage } from "./ashtray";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TurnHistory } from "./turn-history";
import { hasText } from "#src/shared/text";
import { nullable } from "./protocol-fields";

type Phase = DraftTabStatus["phase"];
interface Source {
  readonly options: { readonly ashtray?: Readonly<Pick<AshtrayStorage, "read">> };
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "current">>;
  readonly conversation: Readonly<Pick<ConversationState, "findGeneration" | "getGeneration">>;
  readonly history: Readonly<Pick<TurnHistory, "findClientTurnStatus">>;
}

const unsavedDraftPhase = (generation: DeepReadonly<Generation>): Phase => {
  if (hasText(generation.ashtray?.error) || generation.phase === "failed") {
    return "draftFailed";
  }
  if (generation.phase === "saving") {
    return "saving";
  }
  if (generation.phase === "sending" || generation.phase === "running" || generation.phase === "stopping") {
    return "drafting";
  }
  return "draftIncomplete";
};

type ImplementationStatus = TurnStatus | Generation["phase"];
const implementationPhases: Record<Exclude<ImplementationStatus, "completed">, Phase> = {
  failed: "failed",
  inProgress: "implementing",
  interrupted: "interrupted",
  running: "implementing",
  saving: "implementing",
  sending: "approved",
  stopping: "implementing",
  unknown: "unknown",
};

const implementationPhase = (status: ImplementationStatus, permissions?: PermissionMode): Phase => {
  if (status !== "completed") {
    return implementationPhases[status];
  }
  if (permissions === "ask" || permissions === "full-access") {
    return "completed";
  }
  return "readOnly";
};

const currentPhase = async (
  source: Source,
  threadId: string,
  { clientId, permissions }: Readonly<{ clientId: string; permissions?: PermissionMode }>,
): Promise<Phase> => {
  const generation = source.conversation.getGeneration(clientId);
  if (generation?.threadId === threadId) {
    if ((generation.approvals?.length ?? 0) > 0) {
      return "permissionRequired";
    }
    return implementationPhase(generation.phase, permissions);
  }
  const status = await source.history.findClientTurnStatus(threadId, clientId).catch(() => nullable());
  return implementationPhase(status ?? "unknown", permissions);
};

const savedDraftStatus = async (
  source: Source,
  threadId: string,
  ashtray: DeepReadonly<AshtrayChat> & { readonly draft: { readonly name: string } },
): Promise<DraftTabStatus> => {
  const draftName = ashtray.draft.name;
  try {
    const approval = await source.ashtrayApprovals.current(threadId, ashtray);
    if (!approval) {
      return { draftName, phase: "awaitingApproval" };
    }
    const { clientId } = approval;
    if (!hasText(clientId)) {
      return { draftName, phase: "approved" };
    }
    return { clientId, draftName, phase: await currentPhase(source, threadId, { clientId, permissions: ashtray.permissions }) };
  } catch {
    return { draftName, phase: "unavailable" };
  }
};

const recoverUnsavedDraft = async (source: Source, threadId: string, clientId: string): Promise<DraftTabStatus> => {
  try {
    const turn = await source.history.findClientTurnStatus(threadId, clientId);
    if (turn === "inProgress") {
      return { phase: "drafting" };
    }
    if (turn === "failed") {
      return { phase: "draftFailed" };
    }
    return { phase: "draftIncomplete" };
  } catch {
    return { phase: "unavailable" };
  }
};

const unsavedDraftStatus = async (
  source: Source,
  threadId: string,
  ashtray: DeepReadonly<AshtrayChat>,
): Promise<DraftTabStatus> => {
  const { clientId } = ashtray;
  if (hasText(ashtray.error)) {
    return { phase: "draftFailed" };
  }
  if (!hasText(clientId)) {
    return { phase: "draftIncomplete" };
  }
  const generation = source.conversation.getGeneration(clientId);
  if (generation?.threadId === threadId) {
    return { phase: unsavedDraftPhase(generation) };
  }
  return recoverUnsavedDraft(source, threadId, clientId);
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
