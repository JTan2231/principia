type AshtrayChangeKind = "addition" | "modification" | "removal";

interface AshtrayChange {
  id: number;
  pair: readonly [string, string];
  kind: AshtrayChangeKind;
  layer: string;
  text: string;
  references: string;
}

interface AshtrayDraft {
  name: string;
  systems: readonly string[];
  layers: readonly string[];
  changes: readonly AshtrayChange[];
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
};
