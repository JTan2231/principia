import type { AshtrayRevision } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { RevisionAttempt } from "./revision-attempt";
import type { RevisionOptions } from "./revision-source";
import { settleRevisionActivity } from "./revision-attempt";

type RevisionState = Omit<AshtrayRevision, "draftName" | "revisionId" | "activity">;
class RevisionRegistry {
  protected readonly options: RevisionOptions;

  protected readonly attempts = new Map<string, RevisionAttempt>();
  protected readonly revisions = new Map<string, AshtrayRevision>();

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

  protected finishRevision(attempt: RevisionAttempt, result: DeepReadonly<RevisionState>): void {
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

  private publish(): void {
    this.options.publish(Object.fromEntries(this.revisions));
  }
}
export { RevisionRegistry };
