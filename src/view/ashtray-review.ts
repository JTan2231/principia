import type { AppState, AshtrayConnectionComment, AshtrayDraft, AshtrayRevision } from "./snapshots";
import type { AppBridge } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";
import { settleRequest } from "./settle-request";
import { useReviewComments } from "./use-review-comments";
import { useState } from "react";

const maximumCommentLength = 65_536;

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
  readonly editor?: DraftReview;
  readonly revising: boolean;
}

type ReportError = (threadId: string, error?: string) => void;

interface DraftReview {
  readonly comments?: ReadonlyMap<number, AshtrayConnectionComment>;
  readonly disabled: boolean;
  readonly onComment: (comment: AshtrayConnectionComment) => void;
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

const isRevising = (revision?: AshtrayRevision): boolean =>
  revision?.phase === "sending" || revision?.phase === "running" ||
  revision?.phase === "stopping" || revision?.phase === "saving";

const useReviewRequest = (threadId: string | undefined, reportError: ReportError): ReviewRequestResult => {
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const send = async (id: string, action: () => Promise<void>, fallback: string): Promise<void> => {
    reportError(id);
    setPending(previous => new Set(previous).add(id));
    await settleRequest(action, (error) => {
      if (error instanceof Error && error.message) { reportError(id, error.message); }
      else { reportError(id, fallback); }
    }, () => {
      setPending(previous => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    });
  };
  return { anyInFlight: (pending.size > 0), inFlight: (hasText(threadId) && pending.has(threadId)), send };
};

const resolveDraft = (revision?: AshtrayRevision, savedDraft?: AshtrayDraft | null, liveDraft?: AshtrayDraft | null): ResolveDraftResult => {
  const original = liveDraft ?? savedDraft;
  const replacement = revision?.revisedDraft;
  return {
    draft: replacement ?? original,
    draftCanSubmit: !replacement || original?.name === replacement.name,
  };
};

interface ReviewInput {
  readonly bridge: AppBridge;
  readonly revisions: AppState["ashtrayRevisions"];
  readonly threadId?: string;
  readonly savedDraft?: AshtrayDraft | null;
  readonly liveDraft?: AshtrayDraft | null;
  readonly canReview: boolean;
  readonly ready: boolean;
  readonly busy: boolean;
  readonly reportError: ReportError;
}

interface ReviewSession extends ResolveDraftResult {
  readonly revision?: AshtrayRevision;
  readonly comments: ReturnType<typeof useReviewComments>;
  readonly requests: ReviewRequestResult;
  readonly stops: ReviewRequestResult;
}
const revisionControls = (input: ReviewInput, session: ReviewSession): RevisionControls => {
  const { bridge, busy, canReview, ready, threadId } = input;
  const { comments, draft, draftCanSubmit, requests, revision, stops } = session;
  const revising = requests.inFlight || isRevising(revision);
  const stopping = stops.inFlight || revision?.phase === "stopping";
  const retrying = revision?.canRetrySave === true;
  const submitted = [...comments.connections.values()].filter(comment => Boolean(comment.text.trim()));
  const commentsTooLong = submitted.reduce((length, comment) => length + comment.text.length, 0) > maximumCommentLength;
  const canRevise = canReview && ready && !busy && draftCanSubmit && !revising && (retrying || submitted.length > 0 && !commentsTooLong);
  return {
    canRevise, canStop: ready && (revision?.phase === "sending" || revision?.phase === "running"), commentsTooLong,
    async revise(): Promise<void> {
      if (!hasText(threadId) || !draft || !canRevise) { return; }
      await requests.send(threadId, async () => {
        if (retrying) { await bridge.retryAshtrayRevisionSave({ threadId }); return; }
        await bridge.reviseAshtrayDraft({ comments: submitted, draftName: draft.name, threadId });
      }, "Could not revise the draft.");
    },
    revising, revision, showRevise: canReview,
    async stop(): Promise<void> {
      if (!hasText(threadId) || stopping) { return; }
      await stops.send(threadId, async () => bridge.stopAshtrayRevision({ threadId }), "Could not stop the revision.");
    },
    stopping,
  };
};
const reviewEditor = (input: ReviewInput, session: ReviewSession, revising: boolean): Pick<AshtrayReviewResult, "editor"> => {
  if (!input.canReview || !session.draft) { return {}; }
  return {
    editor: {
      comments: session.comments.connections, disabled: revising || session.revision?.canRetrySave === true || input.busy,
      onComment: session.comments.onComment,
    }
  };
};
const useAshtrayReview = (input: ReviewInput): AshtrayReviewResult => {
  const { revisions, threadId, savedDraft, liveDraft, reportError } = input;
  const revision = revisions?.[threadId ?? ""];
  const resolved = resolveDraft(revision, savedDraft, liveDraft);
  const comments = useReviewComments(revisions, threadId, resolved.draft?.name);
  const requests = useReviewRequest(threadId, reportError);
  const stops = useReviewRequest(threadId, reportError);
  const session = { ...resolved, comments, requests, revision, stops };
  const controls = revisionControls(input, session);
  const anyRevising = requests.anyInFlight || Object.values(revisions ?? {}).some(item => isRevising(item));
  return { ...resolved, ...reviewEditor(input, session, controls.revising), anyRevising, clearComments: comments.clearComments, controls, revising: controls.revising };
};

export { type DraftReview, type RevisionControls, useAshtrayReview };
