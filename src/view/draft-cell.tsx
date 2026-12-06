import type { AshtrayCellComment, AshtrayDraft } from "./snapshots";
import { CellChanges } from "./cell-changes";
import { CellComment } from "./cell-comment";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { ashtrayCellKey } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";
import { optionalAttribute } from "./optional-attribute";

type AshtrayChange = AshtrayDraft["changes"][number];
type Operation = AshtrayChange["kind"];
type CellTarget = Omit<AshtrayCellComment, "text">;

const DraftCell = ({ row, column, layer, operation, entries, openLink, review, openCell, toggle }: {
  readonly row: string;
  readonly column: string;
  readonly layer: string;
  readonly operation: Operation;
  readonly entries?: readonly AshtrayChange[];
  readonly openLink: (url: string) => void;
  readonly review?: DraftReview;
  readonly openCell?: string;
  readonly toggle: (key: string) => void;
}) : React.ReactNode  => {

  const target = React.useMemo((): CellTarget => ({ kind: operation, layer, pair: [row, column] }), [operation, layer, row, column]);
  const key = ashtrayCellKey(target);
  const expanded = openCell === key;
  const editable = Boolean(review && !review.disabled && !expanded);
  const onToggle = React.useCallback(() => { toggle(key); }, [key, toggle]);
  const select = React.useCallback((event: React.MouseEvent<HTMLTableCellElement>) => {
    const source = event.target;
    if (editable && source instanceof Element && !source.closest("a, button, label, textarea") &&
      !hasText(globalThis.getSelection()?.toString())) {
      onToggle();
    }
  }, [editable, onToggle]);
  return <td className={optionalAttribute(row === column, "ashtray-same-system")}
    data-reviewable={optionalAttribute(editable, "")} onClick={select}>
    <CellChanges entries={entries} openLink={openLink} />
    {review && <CellComment target={target} review={review} expanded={expanded} onToggle={onToggle}
      comment={review.comments?.get(key)?.text ?? ""} />}
  </td>;
};

export { DraftCell };
