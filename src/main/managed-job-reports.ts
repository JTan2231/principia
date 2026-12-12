import type { AppRequests, JobReportProgress } from "#src/shared/rpc";
import type { JobReport, JobReportState, ManagedCiJob, ManagedCiSummary } from "#src/shared/managed-ci";
import { isJsonObject, isMissingFile } from "./private-json";
import type { Attempt } from "./managed-attempt";
import type { CodexService } from "#src/codex/service";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedStore } from "./managed-store";
import { jobReportPosition } from "#src/shared/managed-ci";
import { message } from "./managed-attempt";
import { parseJobReport } from "#src/codex/job-report-output";

type StartReport = AppRequests["startJobReport"]["params"];
type RespondToReport = AppRequests["respondToJobReportApproval"]["params"];
type ReportCodex = Pick<CodexService, "originalDraftPermissions" | "generateJobReport" | "respondToJobReportApproval">;

interface ReportEvidence {
  readonly evidence: string;
  readonly job: ManagedCiJob;
  readonly observedAt: number;
}

interface ReportRequest {
  readonly controller: AbortController;
  readonly done: Promise<void>;
}

interface ReportHost {
  readonly available: (input: Readonly<StartReport>) => boolean;
  readonly codex: () => ReportCodex;
  readonly isActive: (threadId: string) => Promise<boolean>;
  readonly store: Readonly<Pick<ManagedStore, "locked" | "readReport" | "saveReport">>;
  readonly publish: (state: DeepReadonly<JobReportState>) => void;
  readonly ready: () => Promise<void>;
  readonly evidenceFor: (record: DeepReadonly<Attempt>) => Promise<ReportEvidence>;
}

const savedReport = (value: unknown): JobReport => {
  if (!isJsonObject(value)) {
    throw new Error("The saved CI report has an invalid format.");
  }
  const { job, observedAt } = value;
  if (typeof observedAt !== "number" || !Number.isFinite(new Date(observedAt).getTime()) ||
    !isJsonObject(job) || typeof job.id !== "string" || typeof job.phase !== "string") {
    throw new Error("The saved CI report has an invalid format.");
  }
  const fields = Object.fromEntries(["stage", "operation", "releaseId", "releasePhase", "releaseStage", "releaseOperation", "retryId"]
    .flatMap((field) => {
      const text = job[field];
      if (typeof text === "string") {
        return [[field, text]];
      }
      return [];
    }));
  return { content: parseJobReport(value.content), job: { ...fields, id: job.id, phase: job.phase }, observedAt };
};

class ManagedJobReports {
  private readonly states = new Map<string, JobReportState>();
  private readonly active = new Map<string, ReportRequest>();
  private readonly host: ReportHost;
  private closing = false;

  public constructor(host: ReportHost) {
    this.host = host;
  }

  public async load({ threadId, clientId }: DeepReadonly<ManagedCiSummary>): Promise<void> {
    try {
      const value = await this.host.store.readReport(clientId);
      this.states.set(clientId, { clientId, report: savedReport(value), running: false, threadId });
    } catch (error) {
      if (!isMissingFile(error)) {
        this.states.set(clientId, { clientId, error: message(error), running: false, threadId });
      }
    }
  }

  public async list(): Promise<JobReportState[]> {
    await this.host.ready();
    return [...this.states.values()];
  }

  public async start(input: Readonly<StartReport>): Promise<void> {
    await this.host.ready();
    if (this.closing || this.active.has(input.clientId)) {
      throw new Error("A report is already in progress or Principia is closing.");
    }
    if (!this.host.available(input)) { throw new Error("This CI job changed or is no longer available."); }
    this.launch(input);
  }

  private launch(input: Readonly<StartReport>): void {
    const { clientId } = input;
    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    const previous = this.states.get(clientId)?.report;
    const state = { ...input, report: previous, requestId, running: true };
    const done = this.generate(state, controller.signal);
    this.active.set(clientId, { controller, done });
    this.publish(state);
  }

  public async respond({ clientId, threadId, requestId, approvalId, approve }: Readonly<RespondToReport>): Promise<void> {
    const state = this.states.get(clientId);
    if (this.closing || state?.running !== true || state.threadId !== threadId ||
      state.requestId !== requestId || state.approval?.id !== approvalId) {
      throw new Error("This report permission request is no longer available.");
    }
    await this.host.codex().respondToJobReportApproval(requestId, approvalId, approve);
  }

  public async remove(clientId: string): Promise<void> {
    const active = this.active.get(clientId);
    active?.controller.abort();
    if (active) {
      await active.done;
    }
    this.states.delete(clientId);
  }

  public async close(): Promise<void> {
    this.closing = true;
    const requests = [...this.active.values()];
    for (const request of requests) {
      request.controller.abort();
    }
    await Promise.allSettled(requests.map(async ({ done }: DeepReadonly<ReportRequest>) => done));
  }

  private publish(state: DeepReadonly<JobReportState>): void {
    if (!this.closing) {
      this.states.set(state.clientId, state);
      this.host.publish(state);
    }
  }

  // Release the attempt while Codex generates the report. Recheck the job before publication.
  private async withJob<Value>(
    { clientId, threadId, jobId }: Readonly<StartReport>,
    signal: Readonly<AbortSignal>,
    run: (record: DeepReadonly<Attempt>) => Promise<Value>,
  ): Promise<Value> {
    return this.host.store.locked(clientId, async (record?: DeepReadonly<Attempt>) => {
      if (record?.status.threadId !== threadId || record.status.phase !== "observing" ||
        record.status.job?.id !== jobId || !await this.host.isActive(threadId)) {
        throw new Error("This CI job changed or is no longer available.");
      }
      signal.throwIfAborted();
      return run(record);
    });
  }

  private async saveReport(id: string, report: DeepReadonly<JobReport>): Promise<void> {
    const previous = await this.host.store.readReport(id).catch((error: unknown) => {
      if (!isMissingFile(error) && !(error instanceof SyntaxError)) { throw error; }
    });
    if (isJsonObject(previous) && typeof previous.observedAt === "number" && previous.observedAt > report.observedAt) {
      throw new Error("A newer CI report is already available.");
    }
    await this.host.store.saveReport(id, report);
  }

  private async investigate(
    state: DeepReadonly<StartReport & { requestId: string }>,
    signal: Readonly<AbortSignal>,
  ): Promise<JobReport> {
    const codex = this.host.codex();
    const permissions = await codex.originalDraftPermissions(state.threadId);
    signal.throwIfAborted();
    if (!permissions) {
      throw new Error("The original drafting access mode is unavailable.");
    }
    const { evidence, job, observedAt } = await this.withJob(state, signal, this.host.evidenceFor);
    signal.throwIfAborted();
    const content = await codex.generateJobReport(state, evidence, permissions, (update: DeepReadonly<JobReportProgress>) => {
      this.progress(state.clientId, state.requestId, update);
    }, signal);
    return { content, job: jobReportPosition(job), observedAt };
  }

  private progress(clientId: string, requestId: string, update: DeepReadonly<JobReportProgress>): void {
    const state = this.states.get(clientId);
    if (state?.running === true && state.requestId === requestId && this.active.get(clientId)?.controller.signal.aborted === false) {
      this.publish({ ...state, approval: update.approval, progress: update.text });
    }
  }

  private async generate(
    state: DeepReadonly<StartReport & { requestId: string; report?: JobReport }>,
    signal: Readonly<AbortSignal>,
  ): Promise<void> {
    const { clientId, threadId, jobId, requestId } = state;
    const idle = { clientId, jobId, requestId, running: false, threadId };
    try {
      const report = await this.investigate(state, signal);
      await this.withJob(state, signal, async () => this.saveReport(clientId, report));
      signal.throwIfAborted();
      this.publish({ ...idle, jobId: report.job.id, report });
    } catch (error) {
      if (!signal.aborted) {
        this.publish({ ...idle, error: message(error), report: state.report });
      }
    } finally {
      this.active.delete(clientId);
    }
  }
}

export { ManagedJobReports, type ReportCodex };
