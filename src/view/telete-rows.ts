import type { ActivityAction, ActivityJob, ActivityReason, ActivityRelease, TeleteAttentionDismissal } from "#src/shared/telete-dashboard";
import { ciStatusTone, jobPhase } from "./ci-run-status";
import type { CiStatusTone } from "./ci-run-status";
import type { DeepReadonly } from "#src/shared/readonly";
import { hasText } from "#src/shared/text";

interface TeleteRowData {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly tone: CiStatusTone;
  readonly threadId?: string;
  readonly updatedAt?: number;
  readonly notes?: readonly string[];
  readonly members?: readonly string[];
  readonly dismissal?: Readonly<TeleteAttentionDismissal>;
}

const actionLabels = new Map([
  ["inspect_failure", "Inspect failure"],
  ["merge", "Authorize merge"],
  ["observe_retry", "Follow retry"],
  ["recover", "Recover job"],
  ["repair", "Accept committed repair"],
  ["retry", "Retry shared release"],
]);
const reasonLabels = new Map([
  ["active_wakes", "Waiting for active wakes"],
  ["cancellation_pending", "Cancellation requested"],
  ["earlier_release", "Waiting for an earlier release"],
  ["maintenance", "Queue held for maintenance"],
  ["manual_integration", "Waiting for integration approval"],
  ["manual_repair", "Waiting for a committed repair"],
  ["paused", "Queue paused"],
  ["queue_order", "Waiting for an earlier job"],
  ["ready", "Ready for the next claim"],
  ["release_member", "Waiting for a release member"],
  ["release_settlement", "Waiting for release settlement"],
  ["shared_slot", "Waiting for the shared slot"],
  ["unresolved_command", "Waiting for recovery of an unresolved command"],
]);

const phaseLabel = (phase: string): string => jobPhase({ phase });
const displayReason = ({ kind, jobId, phase, stateRoot }: DeepReadonly<ActivityReason>): string =>
  [reasonLabels.get(kind) ?? phaseLabel(kind), jobId, hasText(phase) && phaseLabel(phase), stateRoot].filter(Boolean).join(" · ");
const actionLabel = ({ kind }: DeepReadonly<ActivityAction>): string => actionLabels.get(kind) ?? phaseLabel(kind);
const requiresAction = (action?: DeepReadonly<ActivityAction>): boolean => Boolean(action && action.kind !== "observe_retry");

const actionRow = (action: DeepReadonly<ActivityAction>, stateRoot: string): TeleteRowData => ({
  dismissal: { jobId: action.jobId, kind: action.kind, stateRoot },
  id: `${action.kind}/${action.jobId}`, status: actionLabel(action), threadId: action.threadId, title: action.jobId, tone: "attention",
});

const jobRow = (
  { id, phase, reason, stage, threadId, updatedAt }: DeepReadonly<ActivityJob>,
  actions: readonly DeepReadonly<ActivityAction>[],
): TeleteRowData => {
  const notes = [];
  if (hasText(stage)) { notes.push(`Stage · ${phaseLabel(stage)}`); }
  if (reason) { notes.push(displayReason(reason)); }
  const tone = ciStatusTone({ attention: actions.some(action => action.jobId === id && requiresAction(action)), phase });
  return { id, notes, status: phaseLabel(phase), threadId, title: id, tone, updatedAt };
};

const optionalPhaseLabel = (phase?: string): string => {
  if (hasText(phase)) { return phaseLabel(phase); }
  return "";
};
const releaseRow = ({
  action, failure, id, members, membershipPartial, phase, retryId, retryOf,
}: DeepReadonly<ActivityRelease>): TeleteRowData => {
  const notes = [
    membershipPartial && "Partial membership",
    failure && `Failure · ${failure.job} · ${phaseLabel(failure.stage)}`,
    action && `Action target · ${actionLabel(action)} · ${action.jobId}`,
    hasText(retryOf) && `Retry of · ${retryOf}`,
    hasText(retryId) && `Retry · ${retryId}`,
  ].filter(value => typeof value === "string");
  const memberLabels = members.map(member => [member.id, hasText(member.phase) && phaseLabel(member.phase)].filter(Boolean).join(" · "));
  const tone = ciStatusTone({ attention: requiresAction(action), phase });
  return { id, members: memberLabels, notes, status: optionalPhaseLabel(phase), threadId: action?.threadId, title: `Release ${id}`, tone };
};

export { type TeleteRowData, actionRow, jobRow, releaseRow };
