import type { AppEventListener, AppState, Generation } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FreshChat, Submission } from "./service-types";
import { isDefined } from "#src/shared/optional";

const RETAINED_TURNS = 10;
type GenerationEntry = readonly [string, DeepReadonly<Generation>];

const omitGenerations = (generations: DeepReadonly<AppState["generations"]>, clientIds: readonly string[]): AppState["generations"] => {
  const omitted = new Set(clientIds);
  return Object.fromEntries(Object.entries(generations).filter(([id]: GenerationEntry) => !omitted.has(id)));
};

class ConversationState {
  public readonly fresh = new Map<string, FreshChat>();
  public readonly submissions = new Map<string, Submission>();
  private state: AppState = { account: "unknown", connection: "offline", error: null, generations: {} };
  private readonly emit: AppEventListener;
  public constructor(emit: AppEventListener) { this.emit = emit; }

  public get snapshot(): AppState { return this.state; }

  public getGeneration(clientId: string): Generation | undefined {
    if (Object.hasOwn(this.state.generations, clientId)) { return this.state.generations[clientId]; } return undefined;
  }

  public findGeneration(threadId: string): [string, Generation] | undefined {
    return Object.entries(this.state.generations).find(([, generation]: GenerationEntry) => generation.threadId === threadId);
  }

  public registerSubmission(
    submission: Submission,
    generation: DeepReadonly<Generation>,
    previousClientId: string | undefined,
  ): void {
    this.submissions.set(submission.clientId, submission);
    const generations =
      isDefined(previousClientId)
        ? omitGenerations(this.state.generations, [previousClientId])
        : this.state.generations;
    if (isDefined(previousClientId)) {
      this.submissions.delete(previousClientId);
    }
    this.update({ generations: { ...generations, [submission.clientId]: generation } });
  }

  public update(change: DeepReadonly<Partial<AppState>>): void {
    this.state = { ...this.state, ...change };
    this.emit({ state: this.state, type: "state" });
  }

  public patchGeneration(clientId: string, change: DeepReadonly<Partial<Generation>>): void {
    const generation = this.getGeneration(clientId);
    if (!generation) {
      return;
    }
    let generations = { ...this.state.generations, [clientId]: { ...generation, ...change } };
    if (change.phase === "completed" || change.phase === "interrupted") {
      const settled = Object.entries(generations).filter(
        ([id, current]: GenerationEntry) =>
          id !== clientId &&
          Boolean(current.turnId) &&
          (current.phase === "completed" || current.phase === "interrupted"),
      );
      const discarded = settled.slice(0, Math.max(0, settled.length - RETAINED_TURNS + 1)).map(([id]: GenerationEntry) => id);
      if (discarded.length > 0) {
        generations = omitGenerations(generations, discarded);
      }
    }
    this.update({ generations });
  }

  public removeGeneration(threadId: string): void {
    const current = this.findGeneration(threadId);
    if (!current) {
      return;
    }
    const [clientId] = current;
    this.submissions.delete(clientId);
    this.update({ generations: omitGenerations(this.state.generations, [clientId]) });
  }

  public historyChanged(threadId?: string): void {
    this.emit({ threadId, type: "historyChanged" });
  }
}

export { ConversationState, type GenerationEntry };
