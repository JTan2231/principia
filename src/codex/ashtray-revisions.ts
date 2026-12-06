import { AshtrayOutputError, finalDraftText } from "./ashtray";
import type { RevisionOptions, RevisionRequest, RevisionSource } from "./revision-source";
import {
  createAttempt,
  projectTurn,
  readActivity,
  revisionInProgress,
  settleRevisionActivity,
} from "./revision-attempt";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RevisionAttempt } from "./revision-attempt";
import { RevisionForks } from "./revision-source";
import { RevisionRegistry } from "./revision-state";
import type { Turn } from "./generated/v2/Turn";
import { TurnActivity } from "./activity";
import { hasText } from "#src/shared/text";
import { persistRevision } from "./revision-save";
import { readTurnNotification } from "./notifications";

const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Codex could not complete the revision.";
};

class AshtrayRevisions extends RevisionRegistry {
  private readonly forks: RevisionForks;
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: RevisionOptions) {
    super(options);
    this.forks = new RevisionForks(options);
  }

  public async start(request: DeepReadonly<RevisionRequest>): Promise<void> {
    const source = await this.forks.read(request);
    const attempt = createAttempt(request.threadId, request.draftName);
    this.attempts.set(request.threadId, attempt);
    this.setRevision(attempt, { phase: "sending" });
    try {
      await this.startFork(attempt, source);
    } catch (error) {
      this.failStart(attempt, error);
    }
  }
  private failStart(attempt: RevisionAttempt, error: unknown): void {
    const phase = this.revisions.get(attempt.threadId)?.phase;
    if (
      this.attempts.get(attempt.threadId) === attempt &&
      (phase === "sending" || phase === "running" || phase === "stopping")
    ) {
      void this.releaseFork(attempt.forkId);
      this.finishRevision(attempt, { error: errorMessage(error), phase: "failed" });
    }
  }
  private async startFork(attempt: RevisionAttempt, source: RevisionSource): Promise<void> {
    const context = await this.forks.context(source);
    if (this.attempts.get(attempt.threadId) !== attempt) {
      return;
    }
    const { thread, cwd } = await this.forks.fork(attempt.threadId, context);
    this.recordFork(attempt, thread, cwd);
    if (!this.acceptFork(attempt, cwd === context.cwd && thread.projectId === context.source.projectId)) {
      return;
    }
    attempt.turnRequested = true;
    this.handleRevisionTurn(
      attempt,
      await this.forks.start({ clientId: attempt.clientId, forkId: thread.id }, context, source),
    );
  }
  private recordFork(attempt: RevisionAttempt, thread: Readonly<{ ephemeral: boolean; id: string }>, cwd: string): void {
    if (thread.ephemeral && thread.id !== attempt.threadId) {
      attempt.forkId = thread.id;
      attempt.projection = new TurnActivity(true, this.options.images.projector(thread.id, cwd));
    }
  }
  private acceptFork(attempt: RevisionAttempt, matches: boolean): boolean {
    if (this.attempts.get(attempt.threadId) !== attempt) {
      void this.releaseFork(attempt.forkId);
      return false;
    }
    if (!hasText(attempt.forkId) || !matches) {
      throw new Error("Codex could not create an isolated revision in the original working directory.");
    }
    return true;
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
      await this.forks.eligibility(threadId, ashtray);
    }
    await this.saveRevision(attempt);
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
    return [...this.attempts.keys()].map(async (threadId) => this.stop(threadId));
  }

  public pendingSaves(): Promise<void>[] {
    return [...this.attempts.values()].flatMap((attempt) => {
      if (attempt.save) {
        return [attempt.save];
      }
      return [];
    });
  }

  public notify(method: string, params: Readonly<Record<string, unknown>>): boolean {
    if (typeof params.threadId !== "string") {
      return false;
    }
    const attempt = this.revisionForFork(params.threadId);
    if (!attempt) {
      return false;
    }
    this.notifyAttempt(attempt, method, params);
    return true;
  }
  private notifyAttempt(attempt: RevisionAttempt, method: string, params: Readonly<Record<string, unknown>>): void {
    const revision = this.revisions.get(attempt.threadId);
    if (!revision || revision.phase === "saving" || !revisionInProgress(revision)) {
      return;
    }
    if (method === "turn/started" || method === "turn/completed") {
      this.handleRevisionTurn(attempt, readTurnNotification(params).turn);
    } else if (method === "thread/closed") {
      this.finishRevision(attempt, { error: "Codex closed the revision. Revise the draft again.", phase: "failed" });
    } else if (hasText(attempt.turnId) && params.turnId === attempt.turnId) {
      const activity = readActivity(attempt, method, params);
      if (activity) {
        attempt.activity.set(activity.id, activity);
        this.setRevision(attempt, revision);
      }
    }
  }
  private async releaseFork(forkId: string | undefined): Promise<void> {
    if (!hasText(forkId)) {
      return;
    }
    try {
      await this.options.transport.request("thread/unsubscribe", { threadId: forkId });
    } catch {
      // The process releases any remaining ephemeral threads on disconnect.
    }
  }

  private revisionForFork(forkId: string): RevisionAttempt | undefined {
    return [...this.attempts.values()].find((attempt) => attempt.forkId === forkId);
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
    if (
      this.attempts.get(attempt.threadId) !== attempt ||
      !attempt.turnRequested ||
      (hasText(attempt.turnId) && attempt.turnId !== turn.id)
    ) {
      return;
    }
    const phase = this.revisions.get(attempt.threadId)?.phase;
    if (phase !== "sending" && phase !== "running" && phase !== "stopping") {
      return;
    }
    attempt.turnId = turn.id;

    projectTurn(attempt, turn);
    if (turn.status === "inProgress") {
      this.updateRunning(attempt, phase);
    } else {
      this.finishTurn(attempt, turn, phase === "stopping");
    }
  }
  private updateRunning(attempt: RevisionAttempt, phase: string): void {
    if (phase === "stopping") {
      void this.retryInterrupt(attempt);
    } else if (phase === "sending") {
      this.setRevision(attempt, { phase: "running" });
    }
  }
  private async retryInterrupt(attempt: RevisionAttempt): Promise<void> {
    try {
      await this.interruptRevision(attempt);
    } catch {
      // The interrupt handler already reported the error.
    }
  }
  private finishTurn(attempt: RevisionAttempt, turn: Turn, stopping: boolean): void {
    void this.releaseFork(attempt.forkId);
    if (stopping || turn.status === "interrupted") {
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
    this.saveOutput(attempt);
  }
  private saveOutput(attempt: RevisionAttempt): void {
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
    this.setRevision(attempt, { phase: "saving" });
    attempt.save = this.finishSave(attempt, this.writeRevision(attempt));
    return attempt.save;
  }
  private async finishSave(attempt: RevisionAttempt, operation: Readonly<PromiseLike<void>>): Promise<void> {
    try {
      await operation;
    } catch (error) {
      this.finishRevision(attempt, {
        canRetrySave: !(error instanceof AshtrayOutputError),
        error: errorMessage(error),
        phase: "failed",
      });
    } finally {
      delete attempt.save;
    }
  }
  private async writeRevision(attempt: RevisionAttempt): Promise<void> {
    const { draft, updated } = await persistRevision(this.options.ashtray, attempt);
    this.finishRevision(attempt, { phase: "completed", revisedDraft: draft });
    this.options.promote(attempt.threadId, updated);
  }
}
export { AshtrayRevisions };
