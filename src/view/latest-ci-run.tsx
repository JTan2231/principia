import type { CiActionHandler } from "./ci-run-status";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { RunDetails } from "./run-details";
import { ciNeedsAttention } from "./managed-ci";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { labels } from "./labels";
import { runPhrase } from "./ci-run-status";

const lastObserved = "Last observed · ";
const checkedAt = (timestamp?: number): React.ReactNode => {
  if (!isDefined(timestamp)) {
    return false;
  }
  const date = new Date(timestamp);
  return <small>{labels.lastChecked}<time dateTime={date.toISOString()}>{date.toLocaleString()}</time></small>;
};

const LatestCiRun = ({ run, act }: { readonly run: ManagedCiSummary; readonly act: CiActionHandler; }): React.ReactNode => {
  const attention = ciNeedsAttention(run);
  let statusClass = "";
  if (attention) {
    statusClass = "ci-attention";
  }
  return <>
    <output className={statusClass}>{run.unavailable === true && lastObserved}{runPhrase(run)}</output>
    {checkedAt(run.lastChecked)}
    {hasText(run.error) && <p>{run.error}</p>}
    {hasText(run.warning) && <p>{run.warning}</p>}
    <details open={attention} key={run.clientId}>
      <summary>{labels.jobDetailsAndActions}</summary>
      <RunDetails run={run} act={act} />
    </details>
  </>;
};
export { LatestCiRun };
