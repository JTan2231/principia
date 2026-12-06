import type { AshtrayCellComment } from "./snapshots";
import type { DraftReview } from "./ashtray-review";
import React from "react";
import { optionalAttribute } from "./optional-attribute";

type CellTarget = Omit<AshtrayCellComment, "text">;
const commentRows = 3;
const commentLimit = 65_536;
const focusComment = (input: Readonly<Pick<HTMLTextAreaElement, "focus">> | null): void => { input?.focus(); };

const actionText = (expanded: boolean, comment: string): string => {
  if (expanded) {
    return "Close comment";
  }
  if (comment.trim() !== "") {
    return "Edit comment";
  }
  return "Add comment";
};

const cellLabel = ([row, column]: readonly [string, string]): string => {
  if (row === column) {
    return row;
  }
  return `${row} and ${column}`;
};

const CellComment = ({ target, review, expanded, onToggle, comment }: {
  readonly target: CellTarget;
  readonly review: DraftReview;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly comment: string;
}): React.ReactNode => {
  const id = React.useId();
  const label = cellLabel(target.pair);
  const action = actionText(expanded, comment);
  const edit = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    review.onComment({ ...target, text: event.currentTarget.value });
  }, [review, target]);
  const close = React.useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.parentElement?.querySelector("button")?.focus();
      onToggle();
    }
  }, [onToggle]);
  return <div className="ashtray-cell-review">
    <button type="button" className="text-button" aria-label={`${action} for ${label}`}
      aria-expanded={expanded} aria-controls={optionalAttribute(expanded, id)}
      disabled={review.disabled} onClick={onToggle}>{action}</button>
    {expanded && <textarea id={id} ref={focusComment} rows={commentRows} maxLength={commentLimit}
      aria-label={`Comment for ${label}`} disabled={review.disabled} value={comment}
      onChange={edit} onKeyDown={close} />}
  </div>;
};

export { CellComment };
