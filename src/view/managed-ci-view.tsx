import type { CiActionHandler } from "./ci-run-status";
import type { JobReports } from "./use-job-reports";
import { LatestCiRun } from "./latest-ci-run";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { RunDetails } from "./run-details";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { runStatus } from "./ci-run-status";

const ManagedCiView = ({ runs, approved, act, error, jobReports }: {
  readonly runs: readonly ManagedCiSummary[];
  readonly approved: boolean;
  readonly error?: string;
  readonly jobReports: JobReports;
  readonly act: CiActionHandler;
}): React.ReactNode => {
  const latest = runs.at(0);
  const firstEarlierRun = 1;
  const previous = runs.slice(firstEarlierRun);
  if (!approved && !latest) {
    return false;
  }
  const earlier = previous.map(run => {
    const { label, tone } = runStatus(run);
    return <details key={run.clientId}>
      <summary>{labels.earlierApproval}{run.scope}{labels.separator}<span data-ci-status={tone}>{label}</span></summary>
      {hasText(run.error) && <p>{run.error}</p>}
      {hasText(run.warning) && <p>{run.warning}</p>}
      <RunDetails run={run} act={act} />
    </details>;
  });
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Give keyboard users access to the scrollable CI status.
  return <section className="draft-ci" aria-label="CI status" tabIndex={0}>
    <h2>{labels.ciStatus}</h2>
    {hasText(error) && <p role="alert">{error}</p>}
    {!latest && <p>{labels.noCiRecord}</p>}
    {latest && <LatestCiRun key={latest.clientId} run={latest} act={act} jobReports={jobReports} />}
    {earlier}
  </section>;
};
export { ManagedCiView };
