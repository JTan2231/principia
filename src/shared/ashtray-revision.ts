import type { RevisionState } from "./ashtray";

type RevisionPhase = RevisionState["phase"];
const canStopRevision = (phase?: RevisionPhase): boolean => phase === "sending" || phase === "running";
const revisionGenerating = (phase?: RevisionPhase): boolean => canStopRevision(phase) || phase === "stopping";
const revisionInProgress = (phase?: RevisionPhase): boolean => revisionGenerating(phase) || phase === "saving";

export { type RevisionPhase, canStopRevision, revisionGenerating, revisionInProgress };
