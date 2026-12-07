import { isJsonObject, isMissingFile, writePrivateJson } from "./private-json";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteAttentionDismissal } from "#src/shared/telete-dashboard";
import nodePath from "node:path";
import { readFile } from "node:fs/promises";

type Dismissal = DeepReadonly<TeleteAttentionDismissal>;
type Attention = Readonly<Pick<Dismissal, "jobId" | "kind">>;

const nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const isAttentionDismissal = (value: unknown): value is Dismissal =>
  isJsonObject(value) && nonempty(value.stateRoot) && nonempty(value.jobId) && nonempty(value.kind);

const key = (stateRoot: string, { jobId, kind }: Attention): string => JSON.stringify([stateRoot, jobId, kind]);

const readRecords = async (path: string): Promise<readonly Dismissal[]> => {
  try {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(value) || !value.every((entry: unknown) => isAttentionDismissal(entry))) {
      throw new Error("The saved Telete dismissals have an invalid format.");
    }
    return value;
  } catch (error) {
    if (isMissingFile(error)) {
      return [];
    }
    throw error;
  }
};

const settleWrite = async (write: Readonly<PromiseLike<void>>): Promise<void> => {
  try {
    await write;
  } catch {
    // The caller receives the failure. The next dismissal can still be saved.
  }
};

class ActivityDismissals {
  private readonly path: string;
  private readonly records = new Map<string, Dismissal>();
  private loading?: Promise<void>;
  private pending = Promise.resolve();

  public constructor(dataDirectory: string) {
    this.path = nodePath.join(dataDirectory, "telete-activity", "dismissals.json");
  }

  public async load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  private async read(): Promise<void> {
    try {
      for (const record of await readRecords(this.path)) {
        this.records.set(key(record.stateRoot, record), record);
      }
    } catch (error) {
      delete this.loading;
      throw new Error("Could not read saved Telete dismissals.", { cause: error });
    }
  }

  public has(stateRoot: string, action: Attention): boolean {
    return this.records.has(key(stateRoot, action));
  }

  public async flush(): Promise<void> {
    return this.pending;
  }

  public async save(dismissal: Dismissal): Promise<void> {
    const write = this.append(this.pending, dismissal);
    this.pending = settleWrite(write);
    return write;
  }

  private async append(previous: Readonly<PromiseLike<void>>, { stateRoot, jobId, kind }: Dismissal): Promise<void> {
    await previous;
    await this.load();
    const record = { jobId, kind, stateRoot };
    const id = key(stateRoot, record);
    if (!this.records.has(id)) {
      await writePrivateJson(this.path, [...this.records.values(), record]).catch((error: unknown) => {
        throw new Error("Could not save the Telete dismissal.", { cause: error });
      });
      this.records.set(id, record);
    }
  }
}

export { ActivityDismissals };
