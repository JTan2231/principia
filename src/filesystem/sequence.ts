import type { DeepReadonly } from "#src/shared/readonly";

// A failed operation rejects its caller's promise. The next operation can still run.
const settled = async (task: DeepReadonly<PromiseLike<unknown>>): Promise<void> => {
  try {
    await task;
  } catch {
    // Only the caller handles the operation error.
  }
};

class FileSequence {
  private readonly pending = new Map<string, Promise<void>>();
  private closing = false;

  private async after<Value>(key: string, task: () => Promise<Value>): Promise<Value> {
    await this.pending.get(key);
    return task();
  }

  public async run<Value>(key: string, task: () => Promise<Value>): Promise<Value> {
    if (this.closing) { throw new Error("File operations are closing."); }
    const result = this.after(key, task);
    const tail = settled(result);
    this.pending.set(key, tail);
    try {
      return await result;
    } finally {
      if (this.pending.get(key) === tail) { this.pending.delete(key); }
    }
  }

  public readonly flush = async (key?: string): Promise<void> => {
    if (typeof key === "string") {
      await this.pending.get(key);
      return;
    }
    await Promise.all(this.pending.values());
  };

  public readonly close = async (): Promise<void> => {
    this.closing = true;
    await this.flush();
  };
}

export { FileSequence };
