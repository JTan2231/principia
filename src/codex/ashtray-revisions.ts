import { readItemNotification, readTurnNotification } from "./notifications";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ActivityMessage, AppRequests, AppState, AshtrayChat, AshtrayRevision, TurnStatus } from "#src/shared/rpc";
import type { AgentMessage, AshtrayStorage } from "./ashtray";
import type { AshtrayCellComment, AshtrayDraft } from "#src/shared/ashtray";
import {
  AshtrayOutputError,
  ashtrayDeveloperInstructions,
  ashtrayOutputSchema,
  finalDraftText,
  saveAshtrayDraft,
} from "./ashtray";
import { TurnActivity, settleActivity } from "./activity";
import type { CodexTransport } from "./transport";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import { ashtrayCellKey } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";

const JSON_INDENT = 2;

type RevisionRequest = AppRequests["reviseAshtrayDraft"]["params"];
interface RevisionOptions {
  readonly transport: CodexTransport;
  readonly ashtray?: AshtrayStorage;
  readonly readAshtrayGuidelines?: () => Promise<string | null>;
  readonly findTurn: (threadId: string, clientId: string) => Promise<Turn | undefined>;
  readonly checkCwd: (source: Thread) => Promise<string>;
  readonly publish: (revisions: DeepReadonly<AppState["ashtrayRevisions"]>) => void;
  readonly promote: (threadId: string, ashtray: DeepReadonly<AshtrayChat>) => void;
}
interface RevisionAttempt {
  threadId: string;
  draftName: string;
  clientId: string;
  forkId?: string;
  turnRequested: boolean;
  turnId?: string;
  interruptSent: boolean;
  items: Map<string, AgentMessage>;
  projection: TurnActivity;
  activity: Map<string, ActivityMessage>;
  output?: string;
  save?: Promise<void>;
}
type RevisionState = Omit<AshtrayRevision, "draftName" | "revisionId" | "activity">;

const revisionInProgress = (revision: DeepReadonly<AshtrayRevision | undefined>): boolean => 
  (
    revision?.phase === "sending" ||
    revision?.phase === "running" ||
    revision?.phase === "stopping" ||
    revision?.phase === "saving"
  )
;

const revisionComments = (draft: DeepReadonly<AshtrayDraft>, comments: DeepReadonly<readonly AshtrayCellComment[]>): AshtrayCellComment[] => {
  const cells = new Set<string>();
  if (comments.length === 0) {
    throw new Error("Enter at least one cell comment.");
  }
  return comments.map(({ layer, kind, pair, text }) => {
    const [first, second] = pair.toSorted();
    if (!draft.layers.includes(layer) || !draft.systems.includes(first) || !draft.systems.includes(second)) {
      throw new Error("A comment refers to a cell outside the current draft.");
    }
    const key = ashtrayCellKey({ kind, layer, pair });
    if (cells.has(key)) {
      throw new Error("A draft cell has more than one comment.");
    }
    cells.add(key);
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error("Enter a comment for each selected cell.");
    }
    return { kind, layer, pair: [first, second], text: trimmed };
  });
};

const errorMessage = (error: unknown): string => 
  { if (error instanceof Error) { return error.message; } return "Codex could not complete the revision."; }
;

const projectItem = (attempt: RevisionAttempt, item: ThreadItem, completed: boolean): ActivityMessage | undefined => {
  if (completed && item.type === "agentMessage" && !attempt.items.has(item.id)) {
    attempt.items.set(item.id, item);
  }
  return attempt.projection.item(item, completed);
};

const settleRevisionActivity = (attempt: RevisionAttempt, status: TurnStatus): void => {
  for (const [id, activity] of attempt.activity) {
    attempt.activity.set(id, settleActivity(activity, status));
  }
};

class AshtrayRevisions {
  private readonly options: RevisionOptions;

  private readonly attempts = new Map<string, RevisionAttempt>();
  private readonly revisions = new Map<string, AshtrayRevision>();

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: RevisionOptions) {
    this.options = options;
  }

  public async start({ threadId, draftName, comments }: DeepReadonly<RevisionRequest>): Promise<void> {
    const ashtray = await this.options.ashtray?.read(threadId);
    if (!ashtray?.draft || !hasText(ashtray.clientId)) {
      throw new Error("This chat has no saved Ashtray draft to revise.");
    }
    const { draft, clientId: sourceClientId } = ashtray;
    if (draft.name !== draftName) {
      throw new Error("The draft changed. Review the current draft before revising.");
    }
    const cellComments = revisionComments(draft, comments);
    await this.checkEligibility(threadId, ashtray);
    const attempt: RevisionAttempt = {
      activity: new Map(),
      clientId: crypto.randomUUID(),
      draftName,
      interruptSent: false,
      items: new Map(),
      projection: new TurnActivity(true),
      threadId,
      turnRequested: false,
    };
    this.attempts.set(threadId, attempt);
    this.setRevision(attempt, { phase: "sending" });
    try {
      const [{ thread: source }, originalTurn, guidelines] = await Promise.all([
        this.options.transport.request("thread/read", { threadId }),
        this.options.findTurn(threadId, sourceClientId),
        this.options.readAshtrayGuidelines?.(),
      ]);
      if (originalTurn?.status !== "completed") {
        throw new Error("Could not find the original Ashtray drafting turn.");
      }
      const cwd = await this.options.checkCwd(source);
      if (this.attempts.get(threadId) !== attempt) {
        return;
      }
      const { thread: fork, cwd: forkCwd } = await this.options.transport.request("thread/fork", {
        threadId,
        // Use the original drafting turn as the cutoff for every revision.
        lastTurnId: originalTurn.id,
        cwd,
        model: source.model ?? undefined,
        sandbox: "read-only",
        approvalPolicy: "never",
        ephemeral: true,
        excludeTurns: true,
        developerInstructions: ashtrayDeveloperInstructions,
      });
      if (fork.ephemeral && fork.id !== threadId) {
        attempt.forkId = fork.id;
      }
      if (this.attempts.get(threadId) !== attempt) {
        this.releaseFork(attempt.forkId);
        return;
      }
      if (!hasText(attempt.forkId) || forkCwd !== cwd || fork.projectId !== source.projectId) {
        throw new Error("Codex could not create an isolated revision in the original working directory.");
      }
      const prompt = [
        "Revise the Ashtray draft using the cell comments below.",
        "Use the current draft as the baseline. Return the complete revised draft.",
        "## Current Ashtray draft",
        JSON.stringify(draft, null, JSON_INDENT),
        "## Cell comments",
        JSON.stringify(cellComments, null, JSON_INDENT),
      ].join("\n\n");
      attempt.turnRequested = true;
      const { turn } = await this.options.transport.request("turn/start", {
        approvalPolicy: "never",
        clientUserMessageId: attempt.clientId,
        effort: source.reasoningEffort ?? undefined,
        input: [{ text: prompt, text_elements: [], type: "text" }],
        model: source.model ?? undefined,
        outputSchema: ashtrayOutputSchema(guidelines),
        sandboxPolicy: { networkAccess: false, type: "readOnly" },
        summary: "auto",
        threadId: fork.id,
      });
      this.handleRevisionTurn(attempt, turn);
    } catch (error) {
      const phase = this.revisions.get(threadId)?.phase;
      if (
        this.attempts.get(threadId) === attempt &&
        (phase === "sending" || phase === "running" || phase === "stopping")
      ) {
        this.releaseFork(attempt.forkId);
        this.finishRevision(attempt, { error: errorMessage(error), phase: "failed" });
      }
    }
  }

  public async stop(threadId: string): Promise<void> {
    const attempt = this.attempts.get(threadId);
    const phase = this.revisions.get(threadId)?.phase;
    if (!attempt || (phase !== "sending" && phase !== "running")) {
      return;
    }
    if (!attempt.turnRequested) {
      this.finishRevision(attempt, { phase: "interrupted" });
      return;
    }
    this.setRevision(attempt, { phase: "stopping" });
    await this.interruptRevision(attempt);
  }

  public async retrySave(threadId: string): Promise<void> {
    const attempt = this.attempts.get(threadId);
    if (!attempt || this.revisions.get(threadId)?.canRetrySave !== true) {
      throw new Error("This chat has no revised draft save to retry.");
    }
    const ashtray = await this.options.ashtray?.read(threadId);
    if (ashtray) {
      await this.checkEligibility(threadId, ashtray);
    }
    await this.saveRevision(attempt);
  }

  private async checkEligibility(threadId: string, ashtray: DeepReadonly<AshtrayChat>): Promise<void> {
    const lastImplementation = ashtray.implementationClientIds?.at(-1);
    if (!hasText(lastImplementation)) {
      return;
    }
    const turn = await this.options.findTurn(threadId, lastImplementation);
    if (turn?.status === "inProgress" || (turn?.status === "completed" && ashtray.permissions !== "read-only")) {
      throw new Error("This Ashtray draft has already been approved for implementation.");
    }
  }

  public inProgress(threadId: string): boolean {
    return revisionInProgress(this.revisions.get(threadId));
  }

  public disconnect(): void {
    for (const attempt of this.attempts.values()) {
      if (this.inProgress(attempt.threadId) && this.revisions.get(attempt.threadId)?.phase !== "saving") {
        this.finishRevision(attempt, {
          error: "Codex disconnected during revision. Reconnect to revise again.",
          phase: "failed",
        });
      }
    }
  }

  public stopPending(): Promise<void>[] {
    return [...this.attempts.keys()].map( async (threadId) => this.stop(threadId));
  }

  public pendingSaves(): Promise<void>[] {
    return [...this.attempts.values()].flatMap((attempt) => { if (attempt.save) { return [attempt.save]; } return []; });
  }

  public notify(method: string, params: Readonly<Record<string, unknown>>): boolean {
    if (typeof params.threadId !== "string") {
      return false;
    }
    const attempt = this.revisionForFork(params.threadId);
    if (!attempt) {
      return false;
    }
    const revision = this.revisions.get(attempt.threadId);
    if (!revision || revision.phase === "saving" || !revisionInProgress(revision)) {
      return true;
    }
    if (method === "turn/started" || method === "turn/completed") {
      const { turn } = readTurnNotification(params);
      this.handleRevisionTurn(attempt, turn);
    } else if (method === "thread/closed") {
      this.finishRevision(attempt, { error: "Codex closed the revision. Revise the draft again.", phase: "failed" });
    } else if (hasText(attempt.turnId) && params.turnId === attempt.turnId) {
      let activity: ActivityMessage | undefined;
      if (method === "item/started" || method === "item/completed") {
        const { item } = readItemNotification(params);
        activity = projectItem(attempt, item, method === "item/completed");
      } else {
        activity = attempt.projection.notify(method, params);
      }
      if (activity) {
        attempt.activity.set(activity.id, activity);
        this.setRevision(attempt, revision);
      }
    }
    return true;
  }

  private publish(): void {
    this.options.publish(Object.fromEntries(this.revisions));
  }

  private releaseFork(forkId: string | undefined): void {
    if (!hasText(forkId)) {
      return;
    }
    void this.options.transport.request("thread/unsubscribe", { threadId: forkId }).catch(() => {
      // The process releases any remaining ephemeral threads on disconnect.
    });
  }

  private revisionForFork(forkId: string): RevisionAttempt | undefined {
    return [...this.attempts.values()].find((attempt) => attempt.forkId === forkId);
  }

  private setRevision(attempt: RevisionAttempt, revision: DeepReadonly<RevisionState>): void {
    this.revisions.set(attempt.threadId, {
      ...revision,
      activity: [...attempt.activity.values()],
      draftName: attempt.draftName,
      revisionId: attempt.clientId,
    });
    this.publish();
  }

  public clear(threadId: string): void {
    this.attempts.delete(threadId);
    if (this.revisions.delete(threadId)) {
      this.publish();
    }
  }

  public retainActivity(threadId: string): void {
    const revision = this.revisions.get(threadId);
    if (!revision?.activity || revision.activity.length === 0) {
      this.clear(threadId);
      return;
    }
    const { draftName, revisionId, phase, activity } = revision;
    this.attempts.delete(threadId);
    this.revisions.set(threadId, { activity, draftName, phase, revisionId });
    this.publish();
  }

  private finishRevision(attempt: RevisionAttempt, result: DeepReadonly<RevisionState>): void {
    const { threadId } = attempt;
    if (this.attempts.get(threadId) !== attempt) {
      return;
    }
    if (result.phase === "failed" || result.phase === "interrupted") {
      settleRevisionActivity(attempt, result.phase);
    }
    if (result.canRetrySave !== true) {
      this.attempts.delete(threadId);
    }
    this.setRevision(attempt, result);
  }

  private async interruptRevision(attempt: RevisionAttempt): Promise<void> {
    const { forkId, turnId, threadId } = attempt;
    if (!hasText(forkId) || !hasText(turnId) || attempt.interruptSent) {
      return;
    }
    attempt.interruptSent = true;
    try {
      await this.options.transport.request("turn/interrupt", { threadId: forkId, turnId });
    } catch (error) {
      if (this.attempts.get(threadId) === attempt && this.revisions.get(threadId)?.phase === "stopping") {
        attempt.interruptSent = false;
        this.setRevision(attempt, { error: errorMessage(error), phase: "running" });
        throw error;
      }
    }
  }

  private handleRevisionTurn(attempt: RevisionAttempt, turn: Turn): void {
    const { threadId } = attempt;
    if (
      this.attempts.get(threadId) !== attempt ||
      !attempt.turnRequested ||
      (hasText(attempt.turnId) && attempt.turnId !== turn.id)
    ) {
      return;
    }
    const phase = this.revisions.get(threadId)?.phase;
    if (phase !== "sending" && phase !== "running" && phase !== "stopping") {
      return;
    }
    attempt.turnId = turn.id;

    const terminal = turn.status !== "inProgress";
    for (const item of turn.items) {
      const activity = projectItem(attempt, item, terminal);
      if (activity) {
        attempt.activity.set(activity.id, activity);
      }
    }
    if (turn.status === "inProgress") {
      if (phase === "stopping") {
        void this.interruptRevision(attempt).catch(() => {
          // The interrupt handler already reports the error.
        });
      } else if (phase === "sending") {
        this.setRevision(attempt, { phase: "running" });
      }
      return;
    }
    this.releaseFork(attempt.forkId);
    if (phase === "stopping" || turn.status === "interrupted") {
      this.finishRevision(attempt, { phase: "interrupted" });
      return;
    }
    if (turn.status === "failed") {
      this.finishRevision(attempt, {
        error: turn.error?.message ?? "Codex could not revise the draft.",
        phase: "failed",
      });
      return;
    }
    settleRevisionActivity(attempt, turn.status);
    const output = finalDraftText(attempt.items.values());
    attempt.items.clear();
    if (!hasText(output?.trim())) {
      this.finishRevision(attempt, { error: "Codex did not return an Ashtray draft.", phase: "failed" });
      return;
    }
    attempt.output = output;
    void this.saveRevision(attempt);
  }

  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the same pending operation.
  private saveRevision(attempt: RevisionAttempt): Promise<void> {
    if (attempt.save) {
      return attempt.save;
    }
    const { threadId, draftName, forkId, output } = attempt;
    this.setRevision(attempt, { phase: "saving" });
    const save = (async (): Promise<void> => {
      try {
        const storage = this.options.ashtray;
        if (!storage || !hasText(forkId) || !hasText(output)) {
          throw new AshtrayOutputError("No revised Ashtray draft is available to save.");
        }
        const current = await storage.read(threadId);
        if (!current || current.draft?.name !== draftName) {
          throw new AshtrayOutputError("The source draft changed. Review the current draft before revising.");
        }
        // The fork ID gives the revision a distinct save path and keeps retries idempotent.
        const draft = await (storage.saveDraft ? storage.saveDraft(forkId, output) : saveAshtrayDraft(forkId, output));
        const updated = { ...current, draft };
        await storage.write(threadId, updated);
        this.finishRevision(attempt, { phase: "completed", revisedDraft: draft });
        this.options.promote(threadId, updated);
      } catch (error) {
        this.finishRevision(attempt, {
          canRetrySave: !(error instanceof AshtrayOutputError),
          error: errorMessage(error),
          phase: "failed",
        });
      }
    })().finally(() => {
      attempt.save = undefined;
    });
    attempt.save = save;
    return save;
  }
}

export { AshtrayRevisions };
