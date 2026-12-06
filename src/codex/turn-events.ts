import type { AppEventListener, AshtrayChat, Generation } from "../shared/rpc";
import { displayActivity, settleActivity } from "./activity";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { AshtrayRevisions } from "./ashtray-revisions";
import { finalDraftText } from "./ashtray";
import type { ItemCompletedNotification } from "./generated/v2/ItemCompletedNotification";
import type { ItemStartedNotification } from "./generated/v2/ItemStartedNotification";
import type { Turn } from "./generated/v2/Turn";
import type { TurnStartedNotification } from "./generated/v2/TurnStartedNotification";
import type { FreshChat, Params, ServerRequest, Submission } from "./service-types";
import { upsert } from "./transcript";
import { isObject } from "./transport";
import type { IncomingMessage } from "./transport";
import { makeApprovalRequest, rejectServerRequest } from "./turn-approvals";

type Options = {
  submissions: Map<string, Submission>;
  fresh: Map<string, FreshChat>;
  revisions: Pick<AshtrayRevisions, "notify">;
  ashtrayApprovals: Pick<AshtrayApprovals, "forget">;
  getGeneration(clientId: string): Generation | undefined;
  findGeneration(threadId: string): [string, Generation] | undefined;
  patchGeneration(clientId: string, change: Partial<Generation>): void;
  historyChanged(threadId?: string): void;
  emit: AppEventListener;
  interrupt(clientId: string): Promise<void>;
  interruptDelegate(threadId: string, turnId: string): Promise<void>;
  completeDraft(threadId: string, attempt: AshtrayChat, output: string | undefined): Promise<AshtrayChat>;
  finishImplementation(threadId: string, clientId: string, completed: boolean): void;
  notifyAccount(method: string, params: Record<string, unknown>): boolean;
};

const HISTORY_NOTIFICATIONS = new Set([
  "thread/name/updated",
  "thread/archived",
  "thread/unarchived",
  "thread/deleted",
  "thread/reverted",
]);

export class TurnEvents {
  constructor(private readonly options: Options) {}

  receive(message: IncomingMessage): void {
    if (message.type === "request") {
      if (!this.requestApproval(message)) rejectServerRequest(message);
      return;
    }
    const { method, params } = message;
    if (!isObject(params) || this.options.revisions.notify(method, params)) return;
    if (this.options.notifyAccount(method, params) || this.handleHistoryNotification(method, params)) return;

    switch (method) {
      case "serverRequest/resolved":
        this.resolveApproval(params);
        break;
      case "turn/started":
      case "turn/completed": {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The method selects the pinned server's generated notification contract.
        const { threadId, turn } = params as TurnStartedNotification;
        void this.handleTurn(threadId, turn);
        break;
      }
      case "item/started":
      case "item/completed":
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Both methods carry the same generated item shape.
        this.handleItem(params as ItemStartedNotification | ItemCompletedNotification, method === "item/completed");
        break;
      default:
        this.handleActivity(method, params);
    }
  }

  async handleTurn(threadId: string, turn: Turn): Promise<void> {
    const { options } = this;
    const submission = this.rootSubmission(threadId, turn.id);
    const generation = submission && options.getGeneration(submission.clientId);
    const terminal = turn.status !== "inProgress";
    if (!submission || !generation) {
      this.handleDelegatedTurn(threadId, turn, terminal);
      return;
    }
    const { clientId } = submission;
    let messages = generation.messages;
    for (const item of turn.items) {
      const message = submission.transcript.item(messages, item, terminal, terminal && turn.itemsView === "full");
      if (message) messages = upsert(messages, message);
    }
    if (terminal) {
      messages = messages.map(message => settleActivity(message, turn.status));
      this.settleSubmission(threadId, submission);
    }
    if (turn.status === "completed" && generation.ashtray && submission.transcript.draftItems) {
      options.patchGeneration(clientId, { turnId: turn.id, phase: "saving", messages, error: null, approvals: undefined });
      // Notifications can omit turn items. Completed item events and saved history can supply the full text.
      const output = finalDraftText(submission.transcript.draftItems.values());
      const ashtray = await options.completeDraft(threadId, generation.ashtray, output);
      options.patchGeneration(clientId, { phase: "completed", ashtray });
      options.historyChanged(threadId);
      return;
    }
    const phase = turn.status === "inProgress"
      ? generation.phase === "stopping" ? "stopping" : "running"
      : turn.status;
    options.patchGeneration(clientId, {
      turnId: turn.id, phase, messages, error: turn.error?.message ?? null,
      ...(terminal ? { approvals: undefined } : {}),
    });
    if (terminal) {
      if (generation.ashtray?.draft) options.finishImplementation(threadId, clientId, turn.status === "completed");
      options.historyChanged(threadId);
    }
    if (phase === "stopping") {
      void options.interrupt(clientId).catch(() => {
        // The failed interrupt already updates the generation state.
      });
    }
  }

  // oxlint-disable-next-line typescript/require-await -- This RPC handler must reject asynchronously when an approval is stale.
  async respondToApproval({ id, decision }: Params<"respondToApproval">): Promise<void> {
    const submission = [...this.options.submissions.values()].find(current => current.approvals?.has(id) === true);
    const approvals = submission?.approvals;
    const phase = submission && this.options.getGeneration(submission.clientId)?.phase;
    const pending = approvals?.get(id);
    if (!submission || !approvals || !pending || (phase !== "sending" && phase !== "running")) {
      throw new Error("This approval request is no longer pending.");
    }
    pending.message.respond({ result: { decision } });
    approvals.delete(id);
    this.updateApprovals(submission);
  }

  private handleHistoryNotification(method: string, params: Record<string, unknown>): boolean {
    const { options } = this;
    if (method === "thread/closed" && typeof params.threadId === "string") {
      options.fresh.delete(params.threadId);
      return true;
    }
    if (method === "project/changed") {
      options.emit({ type: "projectsChanged" });
      return true;
    }
    if (method === "thread/project/updated" && typeof params.threadId === "string" &&
        (typeof params.projectId === "string" || params.projectId === null)) {
      this.updateThreadProject(params.threadId, params.projectId);
      return true;
    }
    if (!HISTORY_NOTIFICATIONS.has(method)) return false;
    const threadId = typeof params.threadId === "string" ? params.threadId
      : isObject(params.thread) && typeof params.thread.id === "string" ? params.thread.id : undefined;
    if (threadId && (method === "thread/deleted" || method === "thread/archived")) {
      options.fresh.delete(threadId);
      const current = options.findGeneration(threadId);
      if (current?.[1].chat) options.patchGeneration(current[0], { chat: undefined });
    }
    if (threadId && (method === "thread/deleted" || method === "thread/reverted")) options.ashtrayApprovals.forget(threadId);
    options.historyChanged(threadId);
    return true;
  }

  private updateThreadProject(threadId: string, projectId: string | null): void {
    const { options } = this;
    const fresh = options.fresh.get(threadId);
    if (fresh) fresh.chat = { ...fresh.chat, projectId };
    const current = options.findGeneration(threadId);
    if (current?.[1].chat) options.patchGeneration(current[0], { chat: { ...current[1].chat, projectId } });
    options.historyChanged(threadId);
  }

  private handleItem({ threadId, turnId, item }: ItemStartedNotification | ItemCompletedNotification, completed: boolean): void {
    const submission = this.rootSubmission(threadId, turnId);
    const generation = submission && this.options.getGeneration(submission.clientId);
    const approvalItems = (submission ?? this.delegatedSubmission(threadId, turnId))?.approvalItems;
    if (approvalItems && (item.type === "commandExecution" || item.type === "fileChange")) {
      const key = `${threadId}/${turnId}/${item.id}`;
      if (completed) approvalItems.delete(key);
      else approvalItems.set(key, item);
    }
    // A subagent can finish after the parent turn completes, even during the next submission.
    if (completed && item.type === "subAgentActivity" && generation?.turnId !== turnId) {
      const activity = displayActivity(item, true);
      if (activity) this.options.emit({ type: "chatActivity", threadId, turnId, message: activity });
      return;
    }
    if (!submission || !generation) return;
    const entry = submission.transcript.item(generation.messages, item, completed);
    if (entry) this.options.patchGeneration(submission.clientId, { turnId, messages: upsert(generation.messages, entry) });
  }

  private handleActivity(method: string, params: Record<string, unknown>): void {
    const { threadId, turnId } = params;
    if (typeof threadId !== "string" || typeof turnId !== "string") return;
    const submission = this.rootSubmission(threadId, turnId);
    const generation = submission && this.options.getGeneration(submission.clientId);
    if (!submission || !generation) return;
    const message = submission.transcript.notify(generation.messages, method, params);
    if (message) this.options.patchGeneration(submission.clientId, { turnId, messages: upsert(generation.messages, message) });
  }

  private handleDelegatedTurn(threadId: string, turn: Turn, terminal: boolean): void {
    const { options } = this;
    const root = turn.rootTurnId ? [...options.submissions.values()].find(({ clientId }) => {
      const current = options.getGeneration(clientId);
      return current !== undefined && current.turnId === turn.rootTurnId && current.threadId !== threadId;
    }) : undefined;
    if (!root) {
      if (terminal) options.historyChanged(threadId);
      return;
    }
    if (!terminal) {
      root.delegatedTurns.set(threadId, turn.id);
      if (options.getGeneration(root.clientId)?.phase === "stopping") void options.interruptDelegate(threadId, turn.id);
      return;
    }
    if (root.delegatedTurns.get(threadId) === turn.id) root.delegatedTurns.delete(threadId);
    this.clearDelegatedApprovals(root, threadId, turn.id);
  }

  private settleSubmission(threadId: string, submission: Submission): void {
    this.options.fresh.delete(threadId);
    this.options.submissions.delete(submission.clientId);
    for (const { request, message } of submission.approvals?.values() ?? []) {
      if (request.delegated === true) rejectServerRequest(message);
    }
  }

  private rootSubmission(threadId: string, turnId: string): Submission | undefined {
    const current = this.options.findGeneration(threadId);
    if (!current) return undefined;
    const [clientId, generation] = current;
    const submission = this.options.submissions.get(clientId);
    if (submission?.turnRequested === true && submission.previousTurnId !== turnId &&
        (!generation.turnId || generation.turnId === turnId)) return submission;
    return undefined;
  }

  private delegatedSubmission(threadId: string, turnId: string): Submission | undefined {
    return [...this.options.submissions.values()].find(submission => submission.delegatedTurns.get(threadId) === turnId);
  }

  private requestApproval(message: ServerRequest): boolean {
    const { method, params } = message;
    if (!isObject(params) || typeof params.threadId !== "string" || typeof params.turnId !== "string") return false;
    const { threadId, turnId, itemId } = params;
    const root = this.rootSubmission(threadId, turnId);
    const submission = root ?? this.delegatedSubmission(threadId, turnId);
    const generation = submission && this.options.getGeneration(submission.clientId);
    if (!submission?.approvals || !generation || (generation.phase !== "sending" && generation.phase !== "running")) return false;

    const item = typeof itemId === "string" ? submission.approvalItems?.get(`${threadId}/${turnId}/${itemId}`) : undefined;
    const request = makeApprovalRequest(method, params, item);
    if (!request) return false;
    if (!root) request.delegated = true;
    submission.approvals.set(request.id, { request, message, threadId, turnId });
    this.updateApprovals(submission);
    return true;
  }

  private resolveApproval(params: Record<string, unknown>): void {
    for (const submission of this.options.submissions.values()) {
      for (const [id, pending] of submission.approvals ?? []) {
        if (pending.message.id !== params.requestId || (Boolean(params.threadId) && pending.threadId !== params.threadId)) continue;
        submission.approvals?.delete(id);
        this.updateApprovals(submission);
        return;
      }
    }
  }

  private clearDelegatedApprovals(submission: Submission, threadId: string, turnId: string): void {
    let cleared = false;
    for (const [id, approval] of submission.approvals ?? []) {
      if (approval.threadId !== threadId || approval.turnId !== turnId) continue;
      submission.approvals?.delete(id);
      cleared = true;
    }
    if (cleared) this.updateApprovals(submission);
  }

  private updateApprovals(submission: Submission): void {
    const { approvals } = submission;
    this.options.patchGeneration(submission.clientId, {
      approvals: approvals && approvals.size > 0 ? [...approvals.values()].map(value => value.request) : undefined,
    });
  }
}
