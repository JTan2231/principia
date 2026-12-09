/* oxlint-disable eslint/max-lines -- Keep report request and event correlation in one lifecycle owner. */
/* oxlint-disable import/max-dependencies -- Connect the isolated report lifecycle to existing Codex protocol helpers. */
/* oxlint-disable typescript/prefer-readonly-parameter-types -- The runner shares one mutable attempt across transport events and cancellation. */
import type { CodexTransport, IncomingMessage } from "./transport";
import type { JobReportProgress, PermissionMode } from "#src/shared/rpc";
import { readItemNotification, readTurnNotification } from "./notifications";
import { readJobReport, reportInstructions, reportSchema, reportThreadSource } from "./job-report-output";
import type { AgentMessage } from "./ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JobReportContent } from "#src/shared/managed-ci";
import type { PendingReportApproval } from "./job-report-approval";
import type { ServerRequest } from "./service-types";
import type { Turn } from "./generated/v2/Turn";
import { TurnHistory } from "./turn-history";
import { finalDraftText } from "./ashtray";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { optional } from "./protocol-fields";
import { pendingReportApproval } from "./job-report-approval";
import { rejectServerRequest } from "./reject-server-request";
import { startParams } from "./turn-start";

interface ReportAttempt {
  readonly requestId: string;
  readonly chatId: string;
  readonly permissions: PermissionMode;
  readonly update: (progress: DeepReadonly<JobReportProgress>) => void;
  readonly result: PromiseWithResolvers<JobReportContent>;
  readonly messages: Map<string, AgentMessage>;
  readonly approvals: Map<string, PendingReportApproval>;
  threadId?: string;
  turnId?: string;
  text?: string;
  finished: boolean;
  finishing: boolean;
  interrupt: boolean;
}

type JobReportSignal = Readonly<Pick<AbortSignal, "addEventListener" | "removeEventListener" | "throwIfAborted">>;

interface GenerationRequest {
  readonly requestId: string;
  readonly chatId: string;
  readonly evidence: string;
  readonly permissions: PermissionMode;
  readonly update: (progress: DeepReadonly<JobReportProgress>) => void;
}

const reportSandbox = { ask: "workspace-write", "full-access": "danger-full-access", "read-only": "read-only" } as const;
const maxProgressLength = 1024;
const reportTimeout = 300_000;
const firstCharacter = 0;

const threadFrom = (params: Readonly<Record<string, unknown>>): string | undefined => {
  if (typeof params.threadId === "string") {
    return params.threadId;
  }
  if (isObject(params.thread) && typeof params.thread.id === "string") {
    return params.thread.id;
  }
  return optional();
};

const progress = (attempt: Readonly<ReportAttempt>): void => {
  const approval = attempt.approvals.values().next().value?.request;
  attempt.update({ approval, text: attempt.text });
};

const reportError = (attempt: ReportAttempt, error: unknown, interrupt = false): void => {
  if (!attempt.finished) {
    attempt.finished = true;
    attempt.interrupt = interrupt;
    attempt.result.reject(error);
  }
};

class JobReports {
  private readonly transport: Readonly<Pick<CodexTransport, "request" | "startTurn">>;
  private readonly history: TurnHistory;
  private readonly attempts = new Map<string, ReportAttempt>();
  private readonly reportThreads = new Map<string, ReportAttempt | undefined>();
  private readonly cwd: string;

  public constructor(transport: Readonly<Pick<CodexTransport, "request" | "startTurn">>, cwd: string) {
    this.transport = transport;
    this.history = new TurnHistory(transport);
    this.cwd = cwd;
  }

  // oxlint-disable-next-line eslint/max-statements -- Keep the abort listener in the request lifetime.
  public async generate(request: GenerationRequest, signal: JobReportSignal): Promise<JobReportContent> {
    signal.throwIfAborted();
    const { requestId } = request;
    if (this.attempts.has(requestId)) {
      throw new Error("This job report is already running.");
    }
    const attempt = this.createAttempt(request);
    const abort = (): void => { reportError(attempt, new Error("Job report generation stopped."), true); };
    signal.addEventListener("abort", abort, { once: true });
    const deadline = setTimeout(() => {
      reportError(attempt, new Error("Codex timed out while preparing the job report."), true);
    }, reportTimeout);
    void this.run(attempt, request.evidence);
    try {
      return await attempt.result.promise;
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      this.attempts.delete(requestId);
    }
  }

  private createAttempt({ chatId, permissions, requestId, update }: GenerationRequest): ReportAttempt {
    const attempt: ReportAttempt = {
      approvals: new Map(),
      chatId,
      finished: false,
      finishing: false,
      interrupt: false,
      messages: new Map(),
      permissions,
      requestId,
      result: Promise.withResolvers<JobReportContent>(),
      update,
    };
    this.attempts.set(requestId, attempt);
    return attempt;
  }

  private async run(attempt: ReportAttempt, evidence: string): Promise<void> {
    try {
      await this.startTurn(attempt, evidence);
      await attempt.result.promise;
    } catch (error) {
      reportError(attempt, error);
    } finally {
      await this.release(attempt);
    }
  }

  // oxlint-disable-next-line eslint/max-statements -- Keep the turn adjacent to the thread and its policy.
  private async startTurn(attempt: ReportAttempt, evidence: string): Promise<void> {
    const { permissions } = attempt;
    const ask = permissions === "ask";
    const { thread, cwd } = await this.transport.request("thread/start", {
      approvalPolicy: "never",
      ...(ask && { approvalPolicy: "on-request", approvalsReviewer: "user" }),
      config: { "features.shell_tool": false },
      cwd: this.cwd,
      developerInstructions: reportInstructions,
      environments: [],
      ephemeral: false,
      sandbox: reportSandbox[permissions],
      threadSource: reportThreadSource,
    });
    if (thread.ephemeral || thread.threadSource !== reportThreadSource || hasText(thread.forkedFromId) || cwd !== this.cwd) {
      throw new Error("Codex could not create a separate job report.");
    }
    attempt.threadId = thread.id;
    this.reportThreads.set(thread.id, attempt);
    if (attempt.finished) {
      return;
    }
    const { turn } = await this.transport.startTurn({
      ...startParams({ clientId: attempt.requestId, cwd: this.cwd, input: { text: evidence }, permissions }, {
        outputSchema: reportSchema, threadId: thread.id,
      }),
      environments: [],
    }, { chatId: attempt.chatId, label: "Job report" });
    this.handleTurn(attempt, turn);
  }

  // oxlint-disable-next-line eslint/max-statements -- Detect the report marker before routing requests or notifications.
  public receive(message: DeepReadonly<IncomingMessage>): boolean {
    const { method, params } = message;
    if (!isObject(params)) {
      return false;
    }
    const threadId = threadFrom(params);
    if (!hasText(threadId)) {
      return false;
    }
    if (method === "thread/started" && isObject(params.thread) && params.thread.threadSource === reportThreadSource &&
      !this.reportThreads.has(threadId)) {
      this.reportThreads.set(threadId, optional());
    }
    if (!this.reportThreads.has(threadId)) {
      return false;
    }
    const attempt = this.reportThreads.get(threadId);
    if (attempt && !attempt.finished) {
      if (message.type === "request") {
        JobReports.approval(attempt, message, params);
      } else {
        this.notify(attempt, method, params);
      }
    } else if (message.type === "request") {
      rejectServerRequest(message);
    }
    return true;
  }

  private static approval(attempt: ReportAttempt, message: DeepReadonly<ServerRequest>, params: Readonly<Record<string, unknown>>): void {
    if (
      attempt.permissions !== "ask" || typeof params.turnId !== "string" ||
      (hasText(attempt.turnId) && attempt.turnId !== params.turnId)
    ) {
      rejectServerRequest(message);
      return;
    }
    const approval = pendingReportApproval(message, params);
    if (!approval) {
      rejectServerRequest(message);
      return;
    }
    attempt.approvals.set(approval.request.id, approval);
    progress(attempt);
  }

  public respond(requestId: string, approvalId: string, approve: boolean): void {
    const attempt = this.attempts.get(requestId);
    const pending = attempt?.approvals.get(approvalId);
    if (!attempt || !pending || attempt.finished) {
      throw new Error("This job report approval is no longer pending.");
    }
    pending.message.respond({ result: { permissions: { ...(approve && pending.permissions) }, scope: "turn" } });
    attempt.approvals.delete(approvalId);
    progress(attempt);
  }

  private static resolved(attempt: ReportAttempt, requestId: unknown): void {
    for (const [id, approval] of attempt.approvals) {
      if (approval.message.id === requestId) {
        attempt.approvals.delete(id);
        progress(attempt);
        return;
      }
    }
  }

  // oxlint-disable-next-line eslint/max-statements -- Route report notifications by method within the one turn.
  private notify(attempt: ReportAttempt, method: string, params: Readonly<Record<string, unknown>>): void {
    switch (method) {
      case "turn/started":
      case "turn/completed": {
        this.handleTurn(attempt, readTurnNotification(params).turn);
        break;
      }
      case "item/completed": {
        const { item, turnId } = readItemNotification(params);
        if (turnId === attempt.turnId && item.type === "agentMessage") {
          attempt.messages.set(item.id, item);
          if (item.phase === "commentary" && hasText(item.text.trim())) {
            attempt.text = item.text.trim().slice(firstCharacter, maxProgressLength);
            progress(attempt);
          }
        }
        break;
      }
      case "serverRequest/resolved": {
        JobReports.resolved(attempt, params.requestId);
        break;
      }
      case "thread/closed": {
        reportError(attempt, new Error("Codex closed the job report before it completed."));
        break;
      }
      default: {
        break;
      }
    }
  }

  private handleTurn(attempt: ReportAttempt, turn: Turn): void {
    if (hasText(attempt.turnId) && attempt.turnId !== turn.id) {
      return;
    }
    attempt.turnId = turn.id;
    if (attempt.finished || attempt.finishing || turn.status === "inProgress") {
      return;
    }
    if (turn.status !== "completed") {
      reportError(attempt, new Error(turn.error?.message ?? "Codex did not complete the job report."));
      return;
    }
    attempt.finishing = true;
    void this.complete(attempt, turn);
  }

  private async complete(attempt: ReportAttempt, turn: Turn): Promise<void> {
    try {
      const report = await this.readReport(attempt, turn);
      if (!attempt.finished) {
        attempt.finished = true;
        attempt.result.resolve(report);
      }
    } catch (error) {
      reportError(attempt, error);
    }
  }

  private async readReport(attempt: Readonly<ReportAttempt>, turn: Turn): Promise<JobReportContent> {
    for (const item of turn.items) {
      if (item.type === "agentMessage") {
        attempt.messages.set(item.id, item);
      }
    }
    let output = finalDraftText(attempt.messages.values());
    if (!hasText(output) && hasText(attempt.threadId)) {
      const { data } = await this.history.listTurns(attempt.threadId);
      output = finalDraftText(data.find((item) => item.id === turn.id)?.items ?? []);
    }
    return readJobReport(output);
  }

  public disconnect(): void {
    for (const attempt of this.attempts.values()) {
      reportError(attempt, new Error("Codex disconnected during the job report. Reconnect and try again."));
    }
    this.reportThreads.clear();
  }

  // oxlint-disable-next-line eslint/max-statements -- Reject pending approvals and release this report thread together.
  private async release(attempt: Readonly<ReportAttempt>): Promise<void> {
    for (const pending of attempt.approvals.values()) {
      rejectServerRequest(pending.message);
    }
    const { threadId, turnId, interrupt } = attempt;
    if (!hasText(threadId)) {
      return;
    }
    try {
      if (interrupt && hasText(turnId)) {
        await this.transport.request("turn/interrupt", { threadId, turnId });
      }
    } catch {
      // The report can finish while the interrupt is in flight.
    }
    await this.unsubscribe(threadId);
    if (this.reportThreads.get(threadId) === attempt) {
      this.reportThreads.set(threadId, optional());
    }
  }

  private async unsubscribe(threadId: string): Promise<void> {
    try {
      await this.transport.request("thread/unsubscribe", { threadId });
    } catch {
      // A disconnected server has already released the subscription.
    }
  }
}

export { type JobReportSignal, JobReports };
