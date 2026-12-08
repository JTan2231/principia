import type { AppState, AshtrayConnectionComment } from "./snapshots";
import { useCallback, useState } from "react";
import { hasText } from "#src/shared/text";

type ConnectionComments = Readonly<ReadonlyMap<number, AshtrayConnectionComment>>;
interface DraftComments { readonly draftName: string; readonly connections: ConnectionComments; }
type AllComments = Readonly<ReadonlyMap<string, DraftComments>>;
const empty: ConnectionComments = new Map();
interface ReviewCommentsResult {
  readonly connections: ConnectionComments;
  readonly clearComments: (id: string) => void;
  readonly onComment: (comment: AshtrayConnectionComment) => void;
}

const activeComments = (stored: DraftComments | undefined, draftName?: string): ConnectionComments => {
  if (stored && stored.draftName === draftName) { return stored.connections; }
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
const useReviewComments = (revisions: AppState["ashtrayRevisions"], threadId?: string, draftName?: string): ReviewCommentsResult => {
  const [comments, setComments] = useState<AllComments>(() => new Map());
  const [seen, setSeen] = useState(revisions);
  if (revisions !== seen) { setSeen(revisions); setComments(clearCompleted(comments, revisions)); }
  const clearComments = useCallback((id: string): void => {
    setComments(previous => {
      if (!previous.has(id)) { return previous; }
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }, []);
  const onComment = (comment: AshtrayConnectionComment): void => {
    if (!hasText(threadId) || !hasText(draftName)) { return; }
    setComments(previous => {
      const connections = new Map(activeComments(previous.get(threadId), draftName));
      if (comment.text) { connections.set(comment.connectionId, comment); }
      else { connections.delete(comment.connectionId); }
      const next = new Map(previous);
      if (connections.size > 0) { next.set(threadId, { connections, draftName }); }
      else { next.delete(threadId); }
      return next;
    });
  };
  return { clearComments, connections: activeComments(comments.get(threadId ?? ""), draftName), onComment };
};
export { useReviewComments };
