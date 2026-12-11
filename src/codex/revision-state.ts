import type { AshtrayRevision } from "#src/shared/rpc";
import { CodexConnectionError } from "./connection-error";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RevisionAttempt } from "./revision-attempt";
import type { RevisionEvent } from "./revision-transitions";
import type { RevisionOptions } from "./revision-source";
import type { RevisionState } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";
import { settleRevisionActivity } from "./revision-attempt";
import { transitionRevision } from "./revision-transitions";

class RevisionRegistry {
  protected readonly options: RevisionOptions;

  protected readonly attempts = new Map<string, RevisionAttempt>();
  protected readonly revisions = new Map<string, AshtrayRevision>();
  private readonly pendingForkCleanup = new Set<string>();

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- State changes are published by the live revision session.
  public constructor(options: RevisionOptions) {
    this.options = options;
  }
  protected transition(attempt: RevisionAttempt, event: DeepReadonly<RevisionEvent>): boolean {
    const { threadId } = attempt;
    if (event.type !== "start" && this.attempts.get(threadId) !== attempt) {
      return false;
    }
    const state = transitionRevision(this.revisions.get(threadId)?.phase, event);
    if (!state) {
      return false;
    }
    this.updateOwnership(attempt, state.phase);
    this.publishAttempt(attempt, state);
    return true;
  }

  private updateOwnership(attempt: RevisionAttempt, phase: RevisionState["phase"]): void {
    const { threadId } = attempt;
    if (phase === "sending") {
      this.abandonAttempt(threadId);
      this.attempts.set(threadId, attempt);
    } else if (phase === "completed") {
      // The saved chat now owns this fork as its discussion source.
      this.attempts.delete(threadId);
    } else if (phase === "failed" || phase === "interrupted") {
      settleRevisionActivity(attempt, phase);
      this.abandonAttempt(threadId);
    }
  }

  protected publishAttempt(attempt: RevisionAttempt, state: DeepReadonly<RevisionState>): void {
    this.revisions.set(attempt.threadId, {
      ...state,
      activity: [...attempt.activity.values()],
      draftName: attempt.draftName,
      revisionId: attempt.clientId,
    });
    this.publish();
  }

  public clear(threadId: string): void {
    this.abandonAttempt(threadId);
    if (this.revisions.delete(threadId)) {
      this.publish();
    }
  }

  public retainActivity(threadId: string): void {
    const revision = this.revisions.get(threadId);
    if (!revision || revision.activity.length === 0) {
      this.clear(threadId);
      return;
    }
    const state = transitionRevision(revision.phase, { type: "approve" });
    if (state) {
      const { draftName, revisionId, activity } = revision;
      this.abandonAttempt(threadId);
      this.revisions.set(threadId, { ...state, activity, draftName, revisionId });
      this.publish();
    }
  }

  private abandonAttempt(threadId: string): void {
    const attempt = this.attempts.get(threadId);
    this.attempts.delete(threadId);
    this.discardFork(attempt?.forkId);
  }

  public retryForkCleanup(): void {
    for (const threadId of this.pendingForkCleanup) {
      this.pendingForkCleanup.delete(threadId);
      this.discardFork(threadId);
    }
  }

  protected discardFork(forkId: string | undefined): void {
    if (hasText(forkId)) {
      void this.deleteFork(forkId);
    }
  }

  private async deleteFork(threadId: string): Promise<void> {
    try {
      await this.options.transport.request("thread/delete", { threadId });
      await this.options.chatSpeeds?.remove(threadId);
    } catch (error) {
      if (error instanceof CodexConnectionError) {
        this.pendingForkCleanup.add(threadId);
      } else {
        await this.releaseFork(threadId);
      }
    }
  }

  protected async releaseFork(forkId: string | undefined): Promise<void> {
    if (!hasText(forkId)) {
      return;
    }
    try {
      await this.options.transport.request("thread/unsubscribe", { threadId: forkId });
    } catch {
      // The process releases outstanding subscriptions on disconnect.
    }
  }

  private publish(): void {
    this.options.publish(Object.fromEntries(this.revisions));
  }
}
export { RevisionRegistry };
