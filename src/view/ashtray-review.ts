import { useEffect, useState } from "react";
import { ashtrayCellKey } from "../shared/ashtray";
import type { AshtrayCellComment, AshtrayDraft } from "../shared/ashtray";
import type { AppBridge, AppState, AshtrayRevision } from "../shared/rpc";

type CellComments = { draftName: string; cells: Map<string, AshtrayCellComment> };
type ReportError = (threadId: string, error?: string) => void;

export type DraftReview = {
  comments?: ReadonlyMap<string, AshtrayCellComment>;
  disabled: boolean;
  onComment: (comment: AshtrayCellComment) => void;
};

export type RevisionControls = {
  revision?: AshtrayRevision;
  revising: boolean;
  stopping: boolean;
  canStop: boolean;
  showRevise: boolean;
  canRevise: boolean;
  commentsTooLong: boolean;
  revise: () => Promise<void>;
  stop: () => Promise<void>;
};

function isRevising(revision?: AshtrayRevision) {
  return revision?.phase === "sending" || revision?.phase === "running" ||
    revision?.phase === "stopping" || revision?.phase === "saving";
}

function useReviewComments(revisions: AppState["ashtrayRevisions"], threadId?: string, draftName?: string) {
  const [comments, setComments] = useState(() => new Map<string, CellComments>());
  useEffect(() => {
    if (!revisions) return;
    // oxlint-disable-next-line react/set-state-in-effect -- A completed bridge operation clears the submitted comments.
    setComments(previous => {
      let next = previous;
      for (const [id, entry] of previous) {
        const revision = revisions[id];
        if (revision?.phase === "completed" && revision.draftName === entry.draftName) {
          if (next === previous) next = new Map(previous);
          next.delete(id);
        }
      }
      return next;
    });
  }, [revisions]);

  const current = threadId ? comments.get(threadId) : undefined;
  const cells = current?.draftName === draftName ? current?.cells : undefined;

  function clearComments(id: string) {
    setComments(previous => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function onComment(comment: AshtrayCellComment) {
    if (!threadId || !draftName) return;
    setComments(previous => {
      const next = new Map(previous);
      const stored = previous.get(threadId);
      const entries = new Map(stored?.draftName === draftName ? stored.cells : undefined);
      const key = ashtrayCellKey(comment);
      if (comment.text) entries.set(key, comment);
      else entries.delete(key);
      if (entries.size > 0) next.set(threadId, { draftName, cells: entries });
      else next.delete(threadId);
      return next;
    });
  }
  return { cells, onComment, clearComments };
}

function useReviewRequest(threadId: string | undefined, reportError: ReportError) {
  const [pending, setPending] = useState(() => new Set<string>());

  async function send(id: string, action: () => Promise<void>, fallback: string) {
    reportError(id);
    setPending(previous => new Set(previous).add(id));
    try {
      await action();
    } catch (error) {
      reportError(id, error instanceof Error && error.message ? error.message : fallback);
    } finally {
      setPending(previous => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  }
  return { inFlight: Boolean(threadId && pending.has(threadId)), anyInFlight: pending.size > 0, send };
}

function resolveDraft(revision?: AshtrayRevision, savedDraft?: AshtrayDraft | null, liveDraft?: AshtrayDraft | null) {
  const original = savedDraft ?? liveDraft;
  const replacement = revision?.revisedDraft;
  if (replacement && (!original || original.name === revision.draftName)) {
    return { draft: replacement, draftCanSubmit: liveDraft?.name === replacement.name };
  }
  const draft = revision && !replacement && liveDraft?.name === revision.draftName ? liveDraft : original;
  return { draft, draftCanSubmit: true };
}

export function useAshtrayReview({ bridge, revisions, threadId, savedDraft, liveDraft, canReview, ready, busy, reportError }: {
  bridge: AppBridge;
  revisions: AppState["ashtrayRevisions"];
  threadId?: string;
  savedDraft?: AshtrayDraft | null;
  liveDraft?: AshtrayDraft | null;
  canReview: boolean;
  ready: boolean;
  busy: boolean;
  reportError: ReportError;
}) {
  const revision = threadId ? revisions?.[threadId] : undefined;
  const { draft, draftCanSubmit } = resolveDraft(revision, savedDraft, liveDraft);
  const { cells, onComment, clearComments } = useReviewComments(revisions, threadId, draft?.name);
  const requests = useReviewRequest(threadId, reportError);
  const stops = useReviewRequest(threadId, reportError);
  const phase = revision?.phase;
  const revising = requests.inFlight || isRevising(revision);
  const stopping = stops.inFlight || phase === "stopping";
  const retryingSave = revision?.canRetrySave === true;
  const submitted = [...cells?.values() ?? []].filter(comment => Boolean(comment.text.trim()));
  const commentsTooLong = submitted.reduce((length, comment) => length + comment.text.length, 0) > 65_536;
  const canRevise = canReview && ready && !busy && draftCanSubmit && !revising &&
    (retryingSave || (submitted.length > 0 && !commentsTooLong));
  const editor: DraftReview | undefined = canReview && draft ? {
    comments: cells, disabled: revising || retryingSave || busy, onComment,
  } : undefined;
  const controls: RevisionControls = {
    revision, revising, stopping, showRevise: canReview, canRevise, commentsTooLong,
    canStop: ready && (phase === "sending" || phase === "running"),
    async revise() {
      if (!threadId || !draft || !canRevise) return;
      await requests.send(threadId, () => retryingSave ? bridge.retryAshtrayRevisionSave({ threadId }) :
        bridge.reviseAshtrayDraft({ threadId, draftName: draft.name, comments: submitted }), "Could not revise the draft.");
    },
    async stop() {
      if (!threadId || stopping) return;
      await stops.send(threadId, () => bridge.stopAshtrayRevision({ threadId }), "Could not stop the revision.");
    },
  };
  return {
    draft, draftCanSubmit, revising, editor, controls, clearComments,
    anyRevising: requests.anyInFlight || Object.values(revisions ?? {}).some(item => isRevising(item)),
  };
}
