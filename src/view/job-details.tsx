import type { CiField } from "./ci-fields";
import { CiFields } from "./ci-fields";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ManagedCiJob } from "#src/shared/managed-ci";
import type React from "react";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const jobFields = (job: DeepReadonly<ManagedCiJob>, fallback?: string): CiField[] => [
  [labels.job, job.id, "code"],
  [labels.submittedCommit, job.submittedCommit ?? fallback, "code"],
  [labels.resultingCommit, job.resultingCommit, "code"],
  [labels.resultRef, job.resultRef, "code"],
  [labels.sharedRelease, job.releaseId, "code"],
  [labels.releaseCommit, job.releaseCommit, "code"],
  [labels.mergedCommit, job.mergedCommit, "code"],
  [labels.worktreeCleanup, job.mergeCleanup],
  [labels.retryJob, job.retryId, "code"],
  [labels.responsibleJob, job.responsibleJob !== job.id && job.responsibleJob, "code"],
  [labels.stage, job.stage?.replaceAll("_", " ")],
  [labels.blocker, job.blocker?.replaceAll("_", " ")],
  [labels.diagnostics, job.diagnosticPath, "code"],
];

const JobDetails = ({ job, fallbackCommit }: {
  readonly job: DeepReadonly<ManagedCiJob>; readonly fallbackCommit?: string;
}): React.ReactNode => <>
    <CiFields fields={jobFields(job, fallbackCommit)} />
    {hasText(job.detail) && <p>{job.detail}</p>}
  </>;

export { JobDetails };
