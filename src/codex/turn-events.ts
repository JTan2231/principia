import type { AshtrayChat, Generation, Message } from "#src/shared/rpc";
import type { Params, Submission } from "./service-types";
import { displayActivity, settleActivity } from "./activity-message";
import { nullable, optional } from "./protocol-fields";
import { readItemNotification, readTurnNotification } from "./notifications";
import { ApprovalEvents } from "./approval-events";
import type { DeepReadonly } from "#src/shared/readonly";
import { HistoryNotifications } from "./history-notifications";
import type { IncomingMessage } from "./transport";
import type { ItemNotification } from "./notifications";
import type { Options } from "./turn-event-options";
import { SubmissionLookup } from "./submission-lookup";
import type { Turn } from "./generated/v2/Turn";
import { finalDraftText } from "./ashtray";
import { isObject } from "./rpc-requests";
import { rejectServerRequest } from "./reject-server-request";
import { upsert } from "./transcript";

const turnEvent = (status: Turn["status"]): "started" | Exclude<Turn["status"], "inProgress"> => {
  if (status === "inProgress") { return "started"; }
  return status;
};

interface RootTurn {
  readonly generation: DeepReadonly<Generation>;
  readonly submission: Submission;
  readonly threadId: string;
}

const turnMessages = (submission: Submission, previous: DeepReadonly<readonly Message[]>, turn: Turn): readonly Message[] => {
  const terminal = turn.status !== "inProgress";
  let messages = previous;
  for (const item of turn.items) {
    const message = submission.transcript.item(messages, item, {
      completed: terminal,
      fullSnapshot: terminal && turn.itemsView === "full",
    });
    if (message) {
      messages = upsert(messages, message);
    }
  }
  if (terminal) {
    return messages.map((message) => settleActivity(message, turn.status));
  }
  return messages;
};

class TurnEvents {
  private readonly options: Options;
  private readonly lookup: SubmissionLookup;
  private readonly history: HistoryNotifications;
  private readonly approvals: ApprovalEvents;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    this.options = options;
    this.lookup = new SubmissionLookup(options);
    this.history = new HistoryNotifications(options);
    this.approvals = new ApprovalEvents(options, this.lookup, (submission, turnId) => {
      const generation = options.conversation.getGeneration(submission.clientId);
      if (generation) {
        this.updateMessage({ generation, submission, turnId });
      }
    });
  }

  public receive(message: DeepReadonly<IncomingMessage>): void {
    if (message.type === "request") {
      if (!this.approvals.request(message)) {
        rejectServerRequest(message);
      }
      return;
    }
    const { method, params } = message;
    if (!isObject(params) || this.options.revisions.notify(method, params)) {
      return;
    }
    if (this.options.notifyAccount(method, params) || this.history.receive(method, params)) {
      return;
    }

    this.notifyTurn(method, params);
  }

  private notifyTurn(method: string, params: Readonly<Record<string, unknown>>): void {
    switch (method) {
      case "serverRequest/resolved": {
        this.approvals.resolve(params);
        break;
      }
      case "turn/started":
      case "turn/completed": {
        const { threadId, turn } = readTurnNotification(params);
        void this.handleTurn(threadId, turn);
        break;
      }
      case "item/started":
      case "item/completed": {
        this.handleItem(readItemNotification(params), method === "item/completed");
        break;
      }
      default: {
        this.handleActivity(method, params);
      }
    }
  }

  public async handleTurn(threadId: string, turn: Turn): Promise<void> {
    const submission = this.lookup.rootSubmission(threadId, turn.id);
    const generation = submission && this.options.conversation.getGeneration(submission.clientId);
    if (!submission || !generation) {
      this.handleDelegatedTurn(threadId, turn, turn.status !== "inProgress");
      return;
    }
    const settings = submission.pendingStart;
    delete submission.pendingStart;
    if (typeof settings?.nameInput === "string") { this.options.nameChat(threadId, settings.nameInput); }
    await Promise.all([
      settings?.startingSettings && this.options.rememberStartingSettings(threadId, settings.startingSettings),
      settings?.speed && this.options.rememberSpeed(threadId, settings.speed),
      this.handleRootTurn({ generation, submission, threadId }, turn),
    ]);
  }

  private async handleRootTurn({ generation, submission, threadId }: RootTurn, turn: Turn): Promise<void> {
    const messages = turnMessages(submission, generation.messages, turn);
    if (turn.status === "completed" && generation.ashtray && submission.transcript.draftItems) {
      if (!this.options.conversation.transition(submission, "save", {
        approvals: optional(), error: nullable(), messages, turnId: turn.id,
      })) {
        return;
      }
      this.settleSubmission(threadId, submission);
      // Completed item events and saved history can supply text omitted by notifications.
      return this.saveDraft(
        submission,
        { attempt: generation.ashtray, threadId, turnId: turn.id },
        finalDraftText(submission.transcript.draftItems.values()),
      );
    }
    this.updateTurn({ generation, messages, submission, threadId }, turn);
  }

  private async saveDraft(
    submission: Submission,
    { attempt, threadId, turnId }: DeepReadonly<{ attempt: AshtrayChat; threadId: string; turnId: string }>,
    output: string | undefined,
  ): Promise<void> {
    const { conversation } = this.options;
    try {
      const ashtray = await this.options.completeDraft(threadId, attempt, { output, turnId });
      conversation.transition(submission, "saved", { ashtray });
    } catch (error) {
      conversation.transition(submission, "failed", { error: String(error) });
    }
    conversation.historyChanged(threadId);
  }

  private updateTurn(
    { generation, messages, submission, threadId }: RootTurn & { readonly messages: DeepReadonly<readonly Message[]> },
    turn: Turn,
  ): void {
    const { clientId } = submission;
    if (!this.options.conversation.transition(submission, turnEvent(turn.status), {
      error: nullable(turn.error?.message),
      messages,
      turnId: turn.id,
      ...(turn.status !== "inProgress" && { approvals: optional() }),
    })) {
      return;
    }
    if (turn.status === "inProgress") {
      void this.interrupt(submission);
    } else {
      this.settleSubmission(threadId, submission);
      if (generation.ashtray?.draft && generation.ashtray.type !== "ashtray-observation") {
        this.options.finishImplementation(threadId, clientId, turn.status === "completed");
      }
      this.options.conversation.historyChanged(threadId);
    }
  }

  private async interrupt(submission: Submission): Promise<void> {
    if (submission.delivery.stage !== "stopPending") { return; }
    try {
      await this.options.interrupt(submission.clientId);
    } catch {
      // The failed interrupt already updates the generation state.
    }
  }

  // oxlint-disable-next-line typescript/require-await -- Keep validation errors as rejected promises at this RPC boundary.
  public async respondToApproval(input: Params<"respondToApproval">): Promise<void> {
    this.approvals.respond(input);
  }

  private handleItem(notification: ItemNotification, completed: boolean): void {
    const { threadId, turnId, item } = notification;
    const submission = this.lookup.rootSubmission(threadId, turnId);
    const generation = submission && this.options.conversation.getGeneration(submission.clientId);
    this.approvals.recordItem(submission, notification, completed);
    // A subagent can finish after the parent turn completes, even during the next submission.
    if (completed && item.type === "subAgentActivity" && generation?.turnId !== turnId) {
      this.emitActivity(notification);
      return;
    }
    if (!submission || !generation) {
      return;
    }
    this.updateMessage(
      { generation, submission, turnId },
      submission.transcript.item(generation.messages, item, { completed }),
    );
  }

  private emitActivity({ item, threadId, turnId }: ItemNotification): void {
    const activity = displayActivity(item, true);
    if (activity) {
      this.options.emit({ message: activity, threadId, turnId, type: "chatActivity" });
    }
  }

  private handleActivity(method: string, params: Readonly<Record<string, unknown>>): void {
    const { threadId, turnId } = params;
    if (typeof threadId !== "string" || typeof turnId !== "string") {
      return;
    }
    const submission = this.lookup.rootSubmission(threadId, turnId);
    const generation = submission && this.options.conversation.getGeneration(submission.clientId);
    if (!submission || !generation) {
      return;
    }
    const message = submission.transcript.notify(generation.messages, method, params);
    if (message) {
      this.updateMessage({ generation, submission, turnId }, message);
    }
  }

  private updateMessage(
    { generation, submission, turnId }: Pick<RootTurn, "generation" | "submission"> & { readonly turnId: string },
    message?: DeepReadonly<Message>,
  ): void {
    let { messages } = generation;
    if (message) {
      messages = upsert(messages, message);
    }
    if (generation.turnId !== turnId) {
      this.options.conversation.transition(submission, "started", { messages, turnId });
      void this.interrupt(submission);
    } else if (message) {
      this.options.conversation.patchGeneration(submission.clientId, { messages });
    }
  }

  private handleDelegatedTurn(threadId: string, turn: Turn, terminal: boolean): void {
    const root = this.lookup.parent(threadId, turn.rootTurnId);
    if (!root) {
      if (terminal) {
        this.options.conversation.historyChanged(threadId);
      }
      return;
    }
    if (!terminal) {
      this.startDelegate(root, threadId, turn.id);
      return;
    }
    this.finishDelegate(root, threadId, turn.id);
  }

  private finishDelegate(root: Submission, threadId: string, turnId: string): void {
    if (root.delegatedTurns.get(threadId) === turnId) {
      root.delegatedTurns.delete(threadId);
    }
    this.approvals.clearDelegated(root, threadId, turnId);
  }

  private startDelegate(root: Submission, threadId: string, turnId: string): void {
    if (root.delegatedTurns.get(threadId) === turnId) {
      return;
    }
    root.delegatedTurns.set(threadId, turnId);
    if (root.delivery.stage === "interruptRequested") {
      void this.options.interruptDelegate(threadId, turnId);
    }
  }

  private settleSubmission(threadId: string, submission: Submission): void {
    this.options.conversation.fresh.delete(threadId);
    submission.delegatedTurns.clear();
    for (const { request, message } of submission.approvals?.values() ?? []) {
      if (request.delegated === true) {
        rejectServerRequest(message);
      }
    }
    submission.approvals?.clear();
    submission.approvalItems?.clear();
  }
}

export { TurnEvents };
