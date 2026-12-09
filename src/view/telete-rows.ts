import type { ActivityAction, ActivityJob, ActivityReason } from "#src/shared/telete-dashboard";
import { ciStatusTone, jobPhase } from "./ci-run-status";
import type { CiStatusTone } from "./ci-run-status";
import type { DeepReadonly } from "#src/shared/readonly";
import { hasText } from "#src/shared/text";

interface TeleteRowData {
  readonly status: string;
  readonly tone: CiStatusTone;
  readonly threadId?: string;
  readonly notes: readonly string[];
}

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
const jobRow = (
  { id, phase, reason, stage, threadId }: DeepReadonly<ActivityJob>,
  actions: readonly DeepReadonly<ActivityAction>[],
): TeleteRowData => {
  const notes = [];
  if (hasText(stage)) { notes.push(`Stage · ${phaseLabel(stage)}`); }
  if (reason) { notes.push(displayReason(reason)); }
  const tone = ciStatusTone({ attention: actions.some(action => action.jobId === id && action.kind !== "observe_retry"), phase });
  return { notes, status: phaseLabel(phase), threadId, tone };
};

export { jobRow };
