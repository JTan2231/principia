import { jobPhase, runStatus } from "./ci-run-status";
import { CiActionButtons } from "./ci-action-buttons";
import type { CiActionHandler } from "./ci-run-status";
import type { CiField } from "./ci-fields";
import { CiFields } from "./ci-fields";
import { JobDetails } from "./job-details";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { ciEndpointLabels } from "./managed-ci";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const runFields = (run: ManagedCiSummary): CiField[] => [
  [labels.repository, run.repository],
  [labels.config, run.config, "code"],
  [labels.workflow, run.scope],
  [labels.endpoint, ciEndpointLabels[run.endpoint]],
  [labels.developmentWorktree, run.worktree, "code"],
  [labels.committedRevision, !run.job && run.commit, "code"],
];

// Keep the run and its earlier jobs expanded when a newer run arrives.
const RunDetails = ({ run, act, latest }: {
  readonly run: ManagedCiSummary;
  readonly act: CiActionHandler;
  readonly latest: boolean;
}): React.ReactNode => {
  const { label, tone } = runStatus(run);
  const [expanded, setExpanded] = React.useState<boolean>();
  const toggle = React.useCallback((event: React.SyntheticEvent<HTMLDetailsElement>) => {
    setExpanded(event.currentTarget.open);
  }, []);
  const earlier = <>{labels.earlierApproval}{run.scope}{labels.separator}<span data-ci-status={tone}>{label}</span></>;
  const previous = run.previousJobs?.map(job => <details key={job.id}>
    <summary>{labels.earlierJob}{jobPhase(job)}</summary>
    <JobDetails job={job} />
  </details>);
  return <details open={expanded ?? (latest && tone === "attention")} onToggle={toggle}>
    <summary>{(latest && labels.jobDetailsAndActions) || earlier}</summary>
    {!latest && hasText(run.error) && <p>{run.error}</p>}
    {!latest && hasText(run.warning) && <p>{run.warning}</p>}
    <div className="ci-run-details">
      <CiFields fields={runFields(run)} />
      {run.job && <JobDetails job={run.job} fallbackCommit={run.commit} />}
      {previous}
      <CiActionButtons run={run} act={act} />
    </div>
  </details>;
};
export { RunDetails };
