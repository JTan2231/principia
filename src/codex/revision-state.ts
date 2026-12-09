import type { AshtrayRevision } from "#src/shared/rpc";
import { CodexConnectionError } from "./connection-error";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RevisionAttempt } from "./revision-attempt";
import type { RevisionOptions } from "./revision-source";
import { hasText } from "#src/shared/text";
import { settleRevisionActivity } from "./revision-attempt";

type RevisionState = Omit<AshtrayRevision, "draftName" | "revisionId" | "activity">;
class RevisionRegistry {
  protected readonly options: RevisionOptions;

  protected readonly attempts = new Map<string, RevisionAttempt>();
  protected readonly revisions = new Map<string, AshtrayRevision>();
  private readonly pendingForkCleanup = new Set<string>();

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- State changes are published by the live revision session.
  public constructor(options: RevisionOptions) {
    this.options = options;
  }
  protected setRevision(attempt: RevisionAttempt, revision: DeepReadonly<RevisionState>): void {
    this.revisions.set(attempt.threadId, {
      ...revision,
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
    if (!revision?.activity || revision.activity.length === 0) {
      this.clear(threadId);
      return;
    }
    const { draftName, revisionId, phase, activity } = revision;
    this.abandonAttempt(threadId);
    this.revisions.set(threadId, { activity, draftName, phase, revisionId });
    this.publish();
  }

  protected finishRevision(attempt: RevisionAttempt, result: DeepReadonly<RevisionState>): void {
    const { threadId } = attempt;
    if (this.attempts.get(threadId) !== attempt) {
      return;
    }
    if (result.phase === "failed" || result.phase === "interrupted") {
      settleRevisionActivity(attempt, result.phase);
    }
    if (result.phase === "completed") {
      this.attempts.delete(threadId);
    } else if (result.canRetrySave !== true) {
      this.abandonAttempt(threadId);
    }
    this.setRevision(attempt, result);
  }

  protected abandonAttempt(threadId: string): void {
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
