import type { Change, Connection, Kind } from "#ashtray/core/model";

type AshtrayChangeKind = Kind;
type AshtrayChange = Change<number>;

interface AshtrayDraft {
  name: string;
  systems: readonly string[];
  layers: readonly string[];
  changes: readonly AshtrayChange[];
}

type RevisionState =
  | { readonly phase: "sending" | "stopping" | "saving" | "interrupted" }
  | { readonly phase: "running"; readonly error?: string }
  | { readonly phase: "failed" | "retryableSaveFailure"; readonly error: string }
  | { readonly phase: "completed"; readonly revisedDraft: AshtrayDraft }
  | { readonly phase: "archived"; readonly outcome: "completed" | "interrupted" | "failed" };

interface DraftTabStatus {
  readonly draftName?: string;
  /** Identifies the implementation attempt for the current saved revision. */
  readonly clientId?: string;
  readonly phase: "drafting" | "saving" | "draftFailed" | "draftIncomplete" | "unavailable" | "awaitingApproval" | "approved" | "implementing" |
    "permissionRequired" | "completed" | "failed" | "interrupted" | "unknown" | "readOnly";
}

interface AshtrayObservationConnection extends Connection<number> {
  readonly layer: string;
}

interface AshtrayObservation {
  name: string;
  systems: readonly string[];
  layers: readonly string[];
  connections: readonly AshtrayObservationConnection[];
  matrices: Readonly<Record<string, string>>;
}

interface AshtrayConnectionComment {
  connectionId: number;
  text: string;
}

const ASHTRAY_GUIDELINES_MAX_LENGTH = 65_536;

export {
  ASHTRAY_GUIDELINES_MAX_LENGTH,
  type AshtrayChange,
  type AshtrayChangeKind,
  type AshtrayConnectionComment,
  type AshtrayDraft,
  type AshtrayObservation,
  type AshtrayObservationConnection,
  type DraftTabStatus,
  type RevisionState,
};
