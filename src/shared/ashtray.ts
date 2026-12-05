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
