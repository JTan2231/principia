import { AshtrayOutputError, finalDraftText } from "./ashtray";
import { RevisionForks, revisionThreadSource } from "./revision-source";
import type { RevisionOptions, RevisionRequest, RevisionSource } from "./revision-source";
import {
  createAttempt,
  projectTurn,
  readActivity,
  settleRevisionActivity,
} from "./revision-attempt";
import { revisionGenerating, revisionInProgress } from "#src/shared/ashtray-revision";
import type { RevisionAttempt } from "./revision-attempt";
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

  public async start(request: RevisionRequest): Promise<void> {
    const source = await this.forks.read(request);
    const attempt = createAttempt(request.threadId, request.draftName, source.expected);
    if (!this.transition(attempt, { type: "start" })) {
      throw new Error("Wait for the current revision to finish.");
    }
    try {
      await this.startFork(attempt, source);
    } catch (error) {
      this.transition(attempt, { error: errorMessage(error), type: "generationFailed" });
    }
  }
  private async startFork(attempt: RevisionAttempt, source: RevisionSource): Promise<void> {
    const context = await this.forks.context(source);
    if (this.attempts.get(attempt.threadId) !== attempt) {
      return;
    }
    const { thread, cwd, model, reasoningEffort } = await this.forks.fork(attempt.threadId, context);
    this.recordFork(attempt, thread, cwd);
    const matches =
      !thread.ephemeral &&
      thread.threadSource === revisionThreadSource &&
      cwd === context.cwd &&
      thread.projectId === context.source.projectId;
    if (!this.acceptFork(attempt, matches)) {
      return;
    }
    attempt.turnRequested = true;
    this.handleRevisionTurn(
      attempt,
      await this.forks.start({ clientId: attempt.clientId, forkId: thread.id, model, reasoningEffort }, context, source),
    );
  }
  private recordFork(attempt: RevisionAttempt, thread: Readonly<{ forkedFromId: string | null; id: string; projectId: string | null }>, cwd: string): void {
    if (thread.forkedFromId === attempt.threadId && thread.id !== attempt.threadId) {
      const { projectId = thread.projectId } = attempt.expected;
      attempt.fork = { id: thread.id, projectId };
      attempt.projection = new TurnActivity(true, this.options.images.projector(thread.id, cwd));
    }
  }
  private acceptFork(attempt: RevisionAttempt, matches: boolean): boolean {
    if (this.attempts.get(attempt.threadId) !== attempt) {
      this.discardFork(attempt.fork?.id);
      return false;
    }
    if (!hasText(attempt.fork?.id) || !matches) {
      throw new Error("Codex could not create an isolated revision in the original working directory.");
    }
    return true;
  }
  public async stop(threadId: string): Promise<void> {
    const attempt = this.attempts.get(threadId);
    if (attempt && this.transition(attempt, { dispatched: attempt.turnRequested, type: "stop" }) && attempt.turnRequested) {
      await this.interruptRevision(attempt);
    }
  }

  public pendingSave(threadId: string): Promise<void> | undefined {
    return this.attempts.get(threadId)?.save;
  }

  public async retrySave(threadId: string): Promise<void> {
    const attempt = this.attempts.get(threadId);
    if (!attempt?.output || this.revisions.get(threadId)?.phase !== "retryableSaveFailure") {
      throw new Error("This chat has no revised draft save to retry.");
    }
    attempt.save ??= this.retryRetained(attempt);
    try {
      await attempt.save;
    } finally {
      delete attempt.save;
    }
  }

  private async retryRetained(attempt: RevisionAttempt): Promise<void> {
    const ashtray = await this.options.ashtray?.read(attempt.threadId);
    if (ashtray?.draft?.name === attempt.draftName) {
      await this.forks.eligibility(attempt.threadId, ashtray);
    }
    if (this.transition(attempt, { type: "retrySave" })) {
      await this.writeRevision(attempt);
    }
  }

  public inProgress(threadId: string): boolean {
    return revisionInProgress(this.revisions.get(threadId)?.phase);
  }

  public disconnect(): void {
    for (const attempt of this.attempts.values()) {
      this.transition(attempt, {
        error: "Codex disconnected during revision. Reconnect to revise again.",
        type: "generationFailed",
      });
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
    if (!revision || !revisionGenerating(revision.phase)) {
      return;
    }
    if (method === "turn/started" || method === "turn/completed") {
      this.handleRevisionTurn(attempt, readTurnNotification(params).turn);
    } else if (method === "thread/closed") {
      this.transition(attempt, { error: "Codex closed the revision. Revise the draft again.", type: "generationFailed" });
    } else if (hasText(attempt.turnId) && params.turnId === attempt.turnId) {
      const activity = readActivity(attempt, method, params);
      if (activity) {
        attempt.activity.set(activity.id, activity);
        this.publishAttempt(attempt, revision);
      }
    }
  }
  private revisionForFork(forkId: string): RevisionAttempt | undefined {
    return [...this.attempts.values()].find((attempt) => attempt.fork?.id === forkId);
  }

  private async interruptRevision(attempt: RevisionAttempt): Promise<void> {
    const { fork, turnId } = attempt;
    if (!fork || !hasText(turnId) || attempt.interruptSent) {
      return;
    }
    attempt.interruptSent = true;
    try {
      await this.options.transport.request("turn/interrupt", { threadId: fork.id, turnId });
    } catch (error) {
      if (this.transition(attempt, { error: errorMessage(error), type: "interruptFailed" })) {
        attempt.interruptSent = false;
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
    if (!revisionGenerating(phase)) {
      return;
    }
    attempt.turnId = turn.id;

    projectTurn(attempt, turn);
    if (turn.status === "inProgress") {
      this.turnStarted(attempt, phase === "stopping");
    } else {
      this.finishTurn(attempt, turn, phase === "stopping");
    }
  }
  private turnStarted(attempt: RevisionAttempt, stopping: boolean): void {
    if (stopping) {
      void this.retryInterrupt(attempt);
    } else {
      this.transition(attempt, { type: "turnStarted" });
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
    if (stopping || turn.status === "interrupted") {
      this.transition(attempt, { type: "interrupted" });
      return;
    }
    if (turn.status === "failed") {
      this.transition(attempt, {
        error: turn.error?.message ?? "Codex could not revise the draft.",
        type: "generationFailed",
      });
      return;
    }
    settleRevisionActivity(attempt, turn.status);
    this.saveOutput(attempt);
  }
  private saveOutput(attempt: RevisionAttempt): void {
    const output = finalDraftText(attempt.items.values());
    attempt.items.clear();
    const { expected, fork, turnId, threadId } = attempt;
    if (!fork || !hasText(output) || !hasText(output.trim()) || !hasText(turnId)) {
      this.transition(attempt, { error: "Codex did not return an Ashtray draft.", type: "generationFailed" });
      return;
    }
    if (this.transition(attempt, { type: "outputReady" })) {
      attempt.output = { expected, forkId: fork.id, output, projectId: fork.projectId, threadId, turnId };
      attempt.save = this.writeRevision(attempt);
      void this.releaseFork(fork.id);
    }
  }

  private async writeRevision(attempt: RevisionAttempt): Promise<void> {
    try {
      if (!attempt.output) {
        throw new AshtrayOutputError("No revised Ashtray draft is available to save.");
      }
      const { draft, updated } = await persistRevision(this.options.ashtray, attempt.output);
      if (this.transition(attempt, { draft, type: "saved" })) {
        this.options.promote(attempt.threadId, updated);
      }
    } catch (error) {
      this.transition(attempt, {
        error: errorMessage(error),
        retryable: !(error instanceof AshtrayOutputError),
        type: "saveFailed",
      });
    } finally {
      delete attempt.save;
    }
  }
}
export { AshtrayRevisions };
