import type { CiActionHandler } from "./ci-run-status";
import type { JobReports } from "./use-job-reports";
import { LatestCiRun } from "./latest-ci-run";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { RunDetails } from "./run-details";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const ManagedCiView = ({ runs, approved, act, error, jobReports }: {
  readonly runs: readonly ManagedCiSummary[];
  readonly approved: boolean;
  readonly error?: string;
  readonly jobReports: JobReports;
  readonly act: CiActionHandler;
}): React.ReactNode => {
  const latest = runs.at(0);
  if (!approved && !latest) {
    return false;
  }
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Give keyboard users access to the scrollable CI status.
  return <section className="draft-ci" aria-label="CI status" tabIndex={0}>
    <h2>{labels.ciStatus}</h2>
    {hasText(error) && <p role="alert">{error}</p>}
    {!latest && <p>{labels.noCiRecord}</p>}
    {latest && <LatestCiRun key={latest.clientId} run={latest} jobReports={jobReports} />}
    {runs.map(run => <RunDetails key={run.clientId} run={run} act={act} latest={run === latest} />)}
  </section>;
};
export { ManagedCiView };
