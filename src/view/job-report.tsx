import type { JobReportSnapshot, JobReports } from "./use-job-reports";
import { JobReportApproval } from "./job-report-approval";
import { JobReportDetails } from "./job-report-details";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { messageFor } from "./feed";

interface ReportProps {
  readonly run: ManagedCiSummary;
  readonly jobReports: JobReports;
  readonly children?: React.ReactNode;
}

const useReportActions = (
  { clientId, job, threadId }: ManagedCiSummary,
  { respond, start }: JobReports,
  state?: JobReportSnapshot,
): {
  readonly pending: boolean;
  readonly error: string;
  readonly investigate: () => void;
  readonly answer: (event: React.MouseEvent<HTMLButtonElement>) => void;
} => {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const perform = React.useCallback(async (request: () => Promise<void>): Promise<void> => {
    setPending(true);
    setError("");
    try { await request(); }
    catch (error_) { setError(messageFor(error_)); }
    setPending(false);
  }, []);
  const jobId = job?.id;
  const investigate = React.useCallback((): void => {
    if (!hasText(jobId) || pending || state?.running === true) { return; }
    void perform(async () => start({ clientId, jobId, threadId }));
  }, [clientId, jobId, pending, perform, start, state?.running, threadId]);
  const answer = React.useCallback((event: React.MouseEvent<HTMLButtonElement>): void => {
    const { approval, requestId } = state ?? {};
    if (!approval || !hasText(requestId) || pending) { return; }
    const approve = event.currentTarget.value === "approve";
    void perform(async () => respond({ approvalId: approval.id, approve, clientId, requestId, threadId }));
  }, [clientId, pending, perform, respond, state, threadId]);
  return { answer, error, investigate, pending };
};

const reportedError = (error: string, state?: JobReportSnapshot, readError?: string): string | undefined => {
  if (hasText(error)) { return error; }
  if (state) { return state.error; }
  return readError;
};

const JobReport = ({ run, jobReports, children }: ReportProps): React.ReactNode => {
  const state = jobReports.reports.get(run.clientId);
  const { answer, error, investigate, pending } = useReportActions(run, jobReports, state);
  const approval = state?.approval;
  const report = state?.report;
  const running = state?.running === true;
  const failure = reportedError(error, state, jobReports.readError);
  let buttonLabel: string = labels.whatsGoingOn;
  if (report) { buttonLabel = labels.regenerateJobReport; }
  return <>
    <div className="ci-status-row">
      {children}
      {run.job && <button type="button" className="text-button" disabled={running || pending} onClick={investigate}>
        {buttonLabel}
      </button>}
    </div>
    {(running || pending) && <output className="ci-report-progress">{state?.progress ?? labels.jobReportPending}</output>}
    {hasText(failure) && run.job && <p role="alert">{failure}</p>}
    {approval && hasText(state.requestId) && <JobReportApproval approval={approval} pending={pending} answer={answer} />}
    <output className="visually-hidden">{report && !running && labels.jobReportReady}</output>
    {report && <JobReportDetails report={report} run={run} />}
  </>;
};

export { JobReport };
