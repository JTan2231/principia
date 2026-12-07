import type { JobReportSnapshot } from "./use-job-reports";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const JobReportApproval = ({ approval, pending, answer }: {
  readonly approval: NonNullable<JobReportSnapshot["approval"]>;
  readonly pending: boolean;
  readonly answer: (event: React.MouseEvent<HTMLButtonElement>) => void;
}): React.ReactNode => <section className="ci-report-approval" aria-label="Job report access request">
  <p><strong>{labels.jobReportAccess}</strong></p>
  {hasText(approval.reason) && <p>{approval.reason}</p>}
  <pre>{approval.detail}</pre>
  {hasText(approval.cwd) && <p>{labels.workingDirectory}<code>{approval.cwd}</code></p>}
  <div className="ci-actions">
    <button className="secondary-button" type="button" value="decline" disabled={pending} onClick={answer}>{labels.decline}</button>
    <button className="primary-button" type="button" value="approve" disabled={pending} onClick={answer}>{labels.approveOnce}</button>
  </div>
</section>;

export { JobReportApproval };
