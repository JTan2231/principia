import type { AppEventListener, AppState, AshtrayChat, ChatSummary, Generation, Message } from "#src/shared/rpc";
import type { FreshChat, Submission } from "./service-types";
import { deliveryPhase, disconnectedState, nextDelivery } from "./delivery-state";
import type { AshtrayStorage } from "./ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DeliveryEvent } from "./delivery-state";
import { DraftSaves } from "./draft-saves";
import { isDefined } from "#src/shared/optional";
import { optional } from "./protocol-fields";
import { recordedApproval } from "#src/shared/draft-review";
import { settleActivity } from "./activity-message";

type GenerationChange = DeepReadonly<Partial<Omit<Generation, "phase">>>;
const OTHER_RETAINED_TURNS = 9;
type GenerationEntry = readonly [string, DeepReadonly<Generation>];

const promotedSummary = (ashtray: DeepReadonly<AshtrayChat>, chat?: DeepReadonly<ChatSummary>): ChatSummary | undefined => {
  const approval = recordedApproval(ashtray);
  if (chat && ashtray.draft && approval) {
    return { ...chat, approved: approval.phase === "approved", recordName: ashtray.draft.name };
  }
  return chat;
};

const omitGenerations = (
  generations: DeepReadonly<AppState["generations"]>,
  clientIds: readonly string[],
): AppState["generations"] => {
  const omitted = new Set(clientIds);
  return Object.fromEntries(Object.entries(generations).filter(([id]: GenerationEntry) => !omitted.has(id)));
};

class ConversationState {
  public readonly drafts: DraftSaves;
  public readonly fresh = new Map<string, FreshChat>();
  public readonly submissions = new Map<string, Submission>();
  // oxlint-disable-next-line unicorn/no-null -- The initial RPC state has no displayed error.
  private state: AppState = { account: "unknown", connection: "offline", error: null, generations: {} };
  private readonly emit: AppEventListener;
  public constructor(emit: AppEventListener, storage: AshtrayStorage | undefined, readProject: (threadId: string) => Promise<string | null>) {
    this.drafts = new DraftSaves(storage, readProject);
    this.emit = emit;
  }

  public get snapshot(): AppState {
    return this.state;
  }

  public getGeneration(clientId: string): Generation | undefined {
    if (Object.hasOwn(this.state.generations, clientId)) {
      return this.state.generations[clientId];
    }
    // oxlint-disable-next-line eslint/no-undefined -- Inherited object keys do not identify a live generation.
    return undefined;
  }

  public findGeneration(threadId: string): [string, Generation] | undefined {
    return Object.entries(this.state.generations).find(
      ([, generation]: GenerationEntry) => generation.threadId === threadId,
    );
  }

  public registerSubmission(
    submission: Submission,
    generation: DeepReadonly<Omit<Generation, "phase">>,
    previousClientId: string | undefined,
  ): void {
    this.submissions.set(submission.clientId, submission);
    let { generations } = this.state;
    if (isDefined(previousClientId)) {
      generations = omitGenerations(generations, [previousClientId]);
      this.submissions.delete(previousClientId);
    }
    const phase = deliveryPhase(submission.delivery);
    this.update({ generations: { ...generations, [submission.clientId]: { ...generation, phase } } });
  }

  public update(change: DeepReadonly<Partial<AppState>>): void {
    this.state = { ...this.state, ...change };
    this.emit({ state: this.state, type: "state" });
  }

  public transition(submission: Submission, event: DeliveryEvent, change: GenerationChange = {}): boolean {
    const { clientId } = submission;
    const next = nextDelivery(submission.delivery, event);
    if (!next || this.submissions.get(clientId) !== submission) {
      return false;
    }
    submission.delivery = next;
    if (next.stage === "completed" || next.stage === "failed" || next.stage === "interrupted") {
      this.submissions.delete(clientId);
    }
    this.publishGeneration(clientId, { ...change, phase: deliveryPhase(next) });
    return true;
  }

  public disconnectSubmission(submission: Submission): Generation | undefined {
    const { clientId } = submission;
    const generation = this.getGeneration(clientId);
    const next = disconnectedState(submission.delivery);
    if (!next || !generation || this.submissions.get(clientId) !== submission) {
      return optional();
    }
    submission.delivery = next;
    submission.approvalItems?.clear();
    submission.approvals?.clear();
    submission.delegatedTurns.clear();
    return {
      ...generation,
      approvals: optional(),
      error: "Delivery is uncertain. Reconnect to check saved history.",
      messages: generation.messages.map((message: DeepReadonly<Message>) => settleActivity(message, "interrupted")),
      phase: deliveryPhase(next),
    };
  }

  public markDisconnected(submission: Submission): void {
    const generation = this.disconnectSubmission(submission);
    if (generation) {
      this.publishGeneration(submission.clientId, generation);
    }
  }

  public patchGeneration(clientId: string, change: GenerationChange): void {
    this.publishGeneration(clientId, change);
  }

  private publishGeneration(clientId: string, change: DeepReadonly<Partial<Generation>>): void {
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
      const discarded = settled
        .slice(0, Math.max(0, settled.length - OTHER_RETAINED_TURNS))
        .map(([id]: GenerationEntry) => id);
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

  public promote(threadId: string, ashtray: DeepReadonly<AshtrayChat>): void {
    const current = this.findGeneration(threadId);
    const fresh = this.fresh.get(threadId);
    const chat = promotedSummary(ashtray, fresh?.chat ?? current?.[1].chat);
    if (fresh && chat) { fresh.chat = chat; }
    if (current) {
      this.patchGeneration(current[0], { ashtray, chat });
    }
    this.historyChanged(threadId);
  }

  public historyChanged(threadId?: string): void {
    this.emit({ threadId, type: "historyChanged" });
  }
}

export { ConversationState, type GenerationEntry };
