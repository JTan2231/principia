import type { AshtrayDraft, RevisionState } from "#src/shared/ashtray";
import { canStopRevision, revisionGenerating, revisionInProgress } from "#src/shared/ashtray-revision";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RevisionPhase } from "#src/shared/ashtray-revision";
import { optional } from "./protocol-fields";

interface RevisionEvents {
  start: unknown;
  turnStarted: unknown;
  stop: { readonly dispatched: boolean };
  interruptFailed: { readonly error: string };
  interrupted: unknown;
  generationFailed: { readonly error: string };
  outputReady: unknown;
  saveFailed: { readonly error: string; readonly retryable: boolean };
  saved: { readonly draft: DeepReadonly<AshtrayDraft> };
  retrySave: unknown;
  approve: unknown;
}
type RevisionEvent<Kind extends keyof RevisionEvents = keyof RevisionEvents> = {
  [Key in Kind]: { readonly type: Key } & RevisionEvents[Key];
}[Kind];

type TransitionTable = {
  [Key in keyof RevisionEvents]: (phase: RevisionPhase | undefined, event: RevisionEvent<Key>) => RevisionState | undefined;
};
const enter = (allowed: boolean, state: DeepReadonly<RevisionState>): RevisionState | undefined => {
  if (allowed) { return state; }
  return optional();
};

// Each row names the event, its allowed source phases, and its destination.
const transitions: TransitionTable = {
  approve(phase) {
    if (phase === "completed" || phase === "interrupted") { return { outcome: phase, phase: "archived" }; }
    return enter(phase === "failed" || phase === "retryableSaveFailure", { outcome: "failed", phase: "archived" });
  },
  generationFailed: (phase, { error }) => enter(revisionGenerating(phase), { error, phase: "failed" }),
  interruptFailed: (phase, { error }) => enter(phase === "stopping", { error, phase: "running" }),
  interrupted: phase => enter(revisionGenerating(phase), { phase: "interrupted" }),
  outputReady: phase => enter(canStopRevision(phase), { phase: "saving" }),
  retrySave: phase => enter(phase === "retryableSaveFailure", { phase: "saving" }),
  saveFailed(phase, { error, retryable }) {
    if (retryable) { return enter(phase === "saving", { error, phase: "retryableSaveFailure" }); }
    return enter(phase === "saving", { error, phase: "failed" });
  },
  saved: (phase, { draft }) => enter(phase === "saving", { phase: "completed", revisedDraft: draft }),
  start: phase => enter(!revisionInProgress(phase), { phase: "sending" }),
  stop(phase, { dispatched }) {
    if (dispatched) { return enter(canStopRevision(phase), { phase: "stopping" }); }
    return enter(canStopRevision(phase), { phase: "interrupted" });
  },
  turnStarted: phase => enter(phase === "sending", { phase: "running" }),
};
const transitionRevision = <Kind extends keyof RevisionEvents>(phase: RevisionPhase | undefined, event: RevisionEvent<Kind>): RevisionState | undefined =>
  transitions[event.type](phase, event);

export { type RevisionEvent, transitionRevision };
