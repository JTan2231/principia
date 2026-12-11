import type { AshtrayChat, Generation, PermissionMode, TurnStatus } from "./rpc";
import type { DeepReadonly } from "./readonly";
import { isDefined } from "./optional";

type DraftApproval = { readonly phase: "unapproved" } | { readonly phase: "approved"; readonly clientId?: string };
type ImplementationPhase = "idle" | "sending" | "implementing" | "permissionRequired" | "completed" |
  "failed" | "interrupted" | "readOnly" | "unknown" | "missing";
type ImplementationAttempt = { readonly phase: "idle" } |
  { readonly phase: Exclude<ImplementationPhase, "idle">; readonly clientId: string };
interface DraftReviewState {
  readonly draftName: string;
  readonly approval: DraftApproval;
  readonly implementation: ImplementationAttempt;
}

const lastAttempt = -1;
const recordedApproval = ({ draft, approvedDraftName, implementationClientIds }: DeepReadonly<AshtrayChat>): DraftApproval | undefined => {
  if (draft && !isDefined(approvedDraftName)) {
    // oxlint-disable-next-line eslint/no-undefined -- Recover approval from history only for older records.
    return undefined;
  }
  if (draft && approvedDraftName === draft.name) {
    return { clientId: implementationClientIds?.at(lastAttempt), phase: "approved" };
  }
  return { phase: "unapproved" };
};

type TurnPhase = TurnStatus | Generation["phase"];
const turnPhases: Record<Exclude<TurnPhase, "completed">, Exclude<ImplementationPhase, "idle">> = {
  failed: "failed",
  inProgress: "implementing",
  interrupted: "interrupted",
  running: "implementing",
  saving: "implementing",
  sending: "sending",
  stopping: "implementing",
  unknown: "unknown",
};

const implementationPhase = (
  status: TurnPhase,
  permissions?: PermissionMode,
): Exclude<ImplementationPhase, "idle"> => {
  if (status === "completed") {
    if (permissions === "ask" || permissions === "full-access") { return "completed"; }
    return "readOnly";
  }
  return turnPhases[status];
};

const liveImplementation = (live: DeepReadonly<Generation>, permissions?: PermissionMode): Exclude<ImplementationPhase, "idle"> => {
  if ((live.approvals?.length ?? 0) > 0) { return "permissionRequired"; }
  return implementationPhase(live.phase, permissions);
};

const reviewOpen: Record<ImplementationPhase, boolean> = {
  completed: false, failed: true, idle: true, implementing: false, interrupted: true,
  missing: true, permissionRequired: false, readOnly: true, sending: false, unknown: false,
};

const canReviewDraft = (phase: ImplementationPhase): boolean => reviewOpen[phase];

export { type DraftApproval, type DraftReviewState, type ImplementationPhase, canReviewDraft, implementationPhase, liveImplementation, recordedApproval };
