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

type AshtrayCellComment = Pick<AshtrayChange, "layer" | "kind" | "pair"> & { text: string };

type CellAddress = Readonly<Pick<AshtrayChange, "kind" | "layer">> & {
  readonly pair: readonly [string, string];
};

const ASHTRAY_GUIDELINES_MAX_LENGTH = 65_536;
const ashtrayCellKey = ({ layer, kind, pair }: CellAddress): string =>
    JSON.stringify([layer, kind, ...pair.toSorted()]);

export {
  ASHTRAY_GUIDELINES_MAX_LENGTH,
  ashtrayCellKey,
  type AshtrayCellComment,
  type AshtrayChange,
  type AshtrayChangeKind,
  type AshtrayDraft,
};
