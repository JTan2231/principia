import type { AshtrayStorage, DraftSaveOptions } from "./ashtray";
import type { AshtrayChat } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import { completeAshtrayDraft } from "./ashtray";

class DraftSaves {
  public readonly pending = new Map<string, Promise<AshtrayChat>>();
  private readonly storage?: AshtrayStorage;
  private readonly readProject: (threadId: string) => Promise<string | null>;
  public constructor(storage: AshtrayStorage | undefined, readProject: (threadId: string) => Promise<string | null>) {
    this.readProject = readProject;
    this.storage = storage;
  }
  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the pending save.
  public complete(
    threadId: string,
    attempt: DeepReadonly<AshtrayChat>,
    options: DraftSaveOptions,
  ): Promise<AshtrayChat> {
    const pending = this.pending.get(threadId);
    if (pending) {
      return pending;
    }
    if (!this.storage) {
      return Promise.reject(new Error("Ashtray saving is unavailable."));
    }
    const save = this.save(threadId, completeAshtrayDraft(this.storage, threadId, { attempt, ...options, readProject: this.readProject }));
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
