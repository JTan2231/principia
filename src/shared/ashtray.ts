export const ASHTRAY_GUIDELINES_MAX_LENGTH = 65_536;

export type AshtrayChangeKind = "addition" | "modification" | "removal";

export type AshtrayChange = {
  id: number;
  pair: [string, string];
  kind: AshtrayChangeKind;
  layer: string;
  text: string;
  references: string;
};

export type AshtrayDraft = {
  name: string;
  systems: string[];
  layers: string[];
  changes: AshtrayChange[];
};

export type AshtrayCellComment = Pick<AshtrayChange, "layer" | "kind" | "pair"> & { text: string };

export function ashtrayCellKey({ layer, kind, pair }: Omit<AshtrayCellComment, "text">): string {
  return JSON.stringify([layer, kind, ...pair.toSorted()]);
}
