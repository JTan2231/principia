import type { AppState, AshtrayCellComment } from "./snapshots";
import { ashtrayCellKey } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";
import { useState } from "react";

type Cells = Readonly<ReadonlyMap<string, AshtrayCellComment>>;
interface CellComments { readonly draftName: string; readonly cells: Cells; }
type AllComments = Readonly<ReadonlyMap<string, CellComments>>;
const empty: Cells = new Map();
interface ReviewCommentsResult {
  readonly cells: ReadonlyMap<string, AshtrayCellComment>;
  readonly clearComments: (id: string) => void;
  readonly onComment: (comment: AshtrayCellComment) => void;
}

const activeCells = (stored: CellComments | undefined, draftName?: string): Cells => {
  if (stored && stored.draftName === draftName) { return stored.cells; }
  return empty;
};
const clearCompleted = (previous: AllComments, revisions: AppState["ashtrayRevisions"]): AllComments => {
  const next = new Map(previous);
  for (const [id, entry] of previous) {
    const revision = revisions?.[id];
    if (revision?.phase === "completed" && revision.draftName === entry.draftName) { next.delete(id); }
  }
  if (next.size === previous.size) { return previous; }
  return next;
};
const updatedCells = (cells: Cells, comment: AshtrayCellComment): Cells => {
  const entries = new Map(cells);
  const key = ashtrayCellKey(comment);
  if (comment.text) { entries.set(key, comment); }
  else { entries.delete(key); }
  return entries;
};
const useReviewComments = (revisions: AppState["ashtrayRevisions"], threadId?: string, draftName?: string): ReviewCommentsResult => {
  const [comments, setComments] = useState<AllComments>(() => new Map());
  const [seen, setSeen] = useState(revisions);
  if (revisions !== seen) { setSeen(revisions); setComments(clearCompleted(comments, revisions)); }
  const clearComments = (id: string): void => {
    setComments(previous => {
      if (!previous.has(id)) { return previous; }
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  };
  const onComment = (comment: AshtrayCellComment): void => {
    if (!hasText(threadId) || !hasText(draftName)) { return; }
    setComments(previous => {
      const entries = updatedCells(activeCells(previous.get(threadId), draftName), comment);
      const next = new Map(previous);
      if (entries.size > 0) { next.set(threadId, { cells: entries, draftName }); }
      else { next.delete(threadId); }
      return next;
    });
  };
  return { cells: activeCells(comments.get(threadId ?? ""), draftName), clearComments, onComment };
};
export { useReviewComments };
