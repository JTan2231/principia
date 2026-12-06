import type { AshtrayChat } from "#src/shared/rpc";
import type { AshtrayStorage } from "./ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import { completeAshtrayDraft } from "./ashtray";

class DraftSaves {
  public readonly pending = new Map<string, Promise<AshtrayChat>>();
  private readonly storage?: AshtrayStorage;
  public constructor(storage?: AshtrayStorage) {
    this.storage = storage;
  }
  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the pending save.
  public complete(
    threadId: string,
    attempt: DeepReadonly<AshtrayChat>,
    options: Readonly<{ output?: string; retry?: boolean }>,
  ): Promise<AshtrayChat> {
    const pending = this.pending.get(threadId);
    if (pending) {
      return pending;
    }
    if (!this.storage) {
      return Promise.reject(new Error("Ashtray drafting is unavailable."));
    }
    const save = this.save(threadId, completeAshtrayDraft(this.storage, threadId, { attempt, ...options }));
    this.pending.set(threadId, save);
    return save;
  }
  private async save(threadId: string, operation: Readonly<PromiseLike<AshtrayChat>>): Promise<AshtrayChat> {
    try {
      return await operation;
    } finally {
      this.pending.delete(threadId);
    }
  }
}
export { DraftSaves };
