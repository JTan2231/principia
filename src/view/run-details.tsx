import { CiActionButtons } from "./ci-action-buttons";
import type { CiActionHandler } from "./ci-run-status";
import type { CiField } from "./ci-fields";
import { CiFields } from "./ci-fields";
import { JobDetails } from "./job-details";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { ciEndpointLabels } from "./managed-ci";
import { jobPhase } from "./ci-run-status";
import { labels } from "./labels";

const runFields = (run: ManagedCiSummary): CiField[] => [
  [labels.repository, run.repository],
  [labels.config, run.config, "code"],
  [labels.workflow, run.scope],
  [labels.endpoint, ciEndpointLabels[run.endpoint]],
  [labels.developmentWorktree, run.worktree, "code"],
  [labels.committedRevision, !run.job && run.commit, "code"],
];

const RunDetails = ({ run, act }: { readonly run: ManagedCiSummary; readonly act: CiActionHandler; }): React.ReactNode => {
  const previous = run.previousJobs?.map(job => <details key={job.id}>
    <summary>{labels.earlierJob}{jobPhase(job)}</summary>
    <JobDetails job={job} />
  </details>);
  return <div className="ci-run-details">
    <CiFields fields={runFields(run)} />
    {run.job && <JobDetails job={run.job} fallbackCommit={run.commit} />}
    {previous}
    <CiActionButtons run={run} act={act} />
  </div>;
};
export { RunDetails };
