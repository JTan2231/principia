import type { AppState, AshtrayCellComment, AshtrayDraft, AshtrayRevision } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { AppBridge } from "#src/shared/rpc";
import { ashtrayCellKey } from "#src/shared/ashtray";
import { useEffect, useState } from "react";

const maximumCommentLength = 65_536;

interface ReviewCommentsResult {
  readonly cells: ReadonlyMap<string, AshtrayCellComment> | undefined;
  readonly clearComments: (id: string) => void;
  readonly onComment: (comment: AshtrayCellComment) => void;
}

interface ReviewRequestResult {
  readonly anyInFlight: boolean;
  readonly inFlight: boolean;
  readonly send: (id: string, action: () => Promise<void>, fallback: string) => Promise<void>;
}

interface ResolveDraftResult {
  readonly draft: AshtrayDraft | null | undefined;
  readonly draftCanSubmit: boolean;
}

interface AshtrayReviewResult {
  readonly anyRevising: boolean;
  readonly clearComments: (id: string) => void;
  readonly controls: RevisionControls;
  readonly draft: AshtrayDraft | null | undefined;
  readonly draftCanSubmit: boolean;
  readonly editor: DraftReview | undefined;
  readonly revising: boolean;
}

interface CellComments { readonly draftName: string; readonly cells: ReadonlyMap<string, AshtrayCellComment> }
type ReportError = (threadId: string, error?: string) => void;

interface DraftReview {
  readonly comments?: ReadonlyMap<string, AshtrayCellComment>;
  readonly disabled: boolean;
  readonly onComment: (comment: AshtrayCellComment) => void;
}

interface RevisionControls {
  readonly revision?: AshtrayRevision;
  readonly revising: boolean;
  readonly stopping: boolean;
  readonly canStop: boolean;
  readonly showRevise: boolean;
  readonly canRevise: boolean;
  readonly commentsTooLong: boolean;
  readonly revise: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

const isRevising = (revision?: AshtrayRevision) : boolean => {
  return revision?.phase === "sending" || revision?.phase === "running" ||
    revision?.phase === "stopping" || revision?.phase === "saving";
};

const useReviewComments = (revisions: AppState["ashtrayRevisions"], threadId?: string, draftName?: string)  : ReviewCommentsResult => {
  const [comments, setComments] = useState<ReadonlyMap<string, CellComments>>(() => new Map());
  useEffect(() => {
    if (!revisions) {return;}
    setComments(previous => {
      let next: Map<string, CellComments> | undefined;
      for (const [id, entry] of previous) {
        const revision = revisions[id];
        if (revision?.phase === "completed" && revision.draftName === entry.draftName) {
          next ??= new Map(previous);
          next.delete(id);
        }
      }
      return next ?? previous;
    });
  }, [revisions]);

  const current = hasText(threadId) ? comments.get(threadId) : undefined;
const cells = current?.draftName === draftName ? current?.cells : undefined;

  const clearComments = (id: string) : void => {
    setComments(previous => {
      if (!previous.has(id)) {return previous;}
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  };

  const onComment = (comment: AshtrayCellComment) : void => {
    if (!hasText(threadId) || !hasText(draftName)) {return;}
    setComments(previous => {
      const next = new Map(previous);
const stored = previous.get(threadId);
const entries = new Map(stored?.draftName === draftName ? stored.cells : undefined);
const key = ashtrayCellKey(comment);
      if (comment.text) {entries.set(key, comment);}
      else {entries.delete(key);}
      if ((entries.size > 0)) {next.set(threadId, { draftName, cells: entries });}
      else {next.delete(threadId);}
      return next;
    });
  };
  return { cells, clearComments, onComment };
};

const useReviewRequest = (threadId: string | undefined, reportError: ReportError)  : ReviewRequestResult => {
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const send = async (id: string, action: () => Promise<void>, fallback: string) : Promise<void> => {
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
  };
  return { anyInFlight: (pending.size > 0), inFlight: (hasText(threadId) && pending.has(threadId)), send };
};

const resolveDraft = (revision?: AshtrayRevision, savedDraft?: AshtrayDraft | null, liveDraft?: AshtrayDraft | null)  : ResolveDraftResult => {
  const original = liveDraft ?? savedDraft;
const replacement = revision?.revisedDraft;
  return {
    draft: replacement ?? original,
    draftCanSubmit: !replacement || original?.name === replacement.name,
  };
};

const useAshtrayReview = ({ bridge, revisions, threadId, savedDraft, liveDraft, canReview, ready, busy, reportError }: {
  readonly bridge: AppBridge;
  readonly revisions: AppState["ashtrayRevisions"];
  readonly threadId?: string;
  readonly savedDraft?: AshtrayDraft | null;
  readonly liveDraft?: AshtrayDraft | null;
  readonly canReview: boolean;
  readonly ready: boolean;
  readonly busy: boolean;
  readonly reportError: ReportError;
})  : AshtrayReviewResult => {
  const revision = hasText(threadId) ? revisions?.[threadId] : undefined;
const { draft, draftCanSubmit } = resolveDraft(revision, savedDraft, liveDraft);
const { cells, onComment, clearComments } = useReviewComments(revisions, threadId, draft?.name);
const requests = useReviewRequest(threadId, reportError);
const stops = useReviewRequest(threadId, reportError);
const phase = revision?.phase;
const revising = requests.inFlight || isRevising(revision);
const stopping = stops.inFlight || phase === "stopping";
const retryingSave = revision?.canRetrySave === true;
const submitted = [...cells?.values() ?? []].filter(comment => Boolean(comment.text.trim()));
const commentsTooLong = submitted.reduce((length, comment) => length + comment.text.length, 0) > maximumCommentLength;
const canRevise = canReview && ready && !busy && draftCanSubmit && !revising &&
    (retryingSave || ((submitted.length > 0) && !commentsTooLong));
const editor: DraftReview | undefined = canReview && draft ? {
    comments: cells, disabled: revising || retryingSave || busy, onComment,
  } : undefined;
const controls: RevisionControls = {
    canRevise, canStop: ready && (phase === "sending" || phase === "running"), commentsTooLong, async revise() {
      if (!hasText(threadId) || !draft || !canRevise) return;
      await requests.send(threadId,  async () => {
        if (retryingSave) { await bridge.retryAshtrayRevisionSave({ threadId }); return; }
        await bridge.reviseAshtrayDraft({ threadId, draftName: draft.name, comments: submitted });
      }, "Could not revise the draft.");
    }, revising, revision, showRevise: canReview, async stop() {
      if (!hasText(threadId) || stopping) return;
      await stops.send(threadId,  async () => bridge.stopAshtrayRevision({ threadId }), "Could not stop the revision.");
    }, stopping,
  };
  return {
    anyRevising: requests.anyInFlight || Object.values(revisions ?? {}).some(item => isRevising(item)), clearComments, controls, draft, draftCanSubmit, editor, revising,
  };
};

export { useAshtrayReview, type DraftReview, type RevisionControls };
