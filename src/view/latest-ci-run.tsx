import type { CiActionHandler } from "./ci-run-status";
import type { ManagedCiSummary } from "./snapshots";
import React from "react";
import { RunDetails } from "./run-details";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { labels } from "./labels";
import { runStatus } from "./ci-run-status";

const checkedAt = (timestamp?: number): React.ReactNode => {
  if (!isDefined(timestamp)) {
    return false;
  }
  const date = new Date(timestamp);
  return <small>{labels.lastChecked}<time dateTime={date.toISOString()}>{date.toLocaleString()}</time></small>;
};

const LatestCiRun = ({ run, act }: { readonly run: ManagedCiSummary; readonly act: CiActionHandler; }): React.ReactNode => {
  const { label, tone } = runStatus(run);
  return <>
    <output data-ci-status={tone}>{label}</output>
    {checkedAt(run.lastChecked)}
    {hasText(run.error) && <p>{run.error}</p>}
    {hasText(run.warning) && <p>{run.warning}</p>}
    <details open={tone === "attention"} key={run.clientId}>
      <summary>{labels.jobDetailsAndActions}</summary>
      <RunDetails run={run} act={act} />
    </details>
  </>;
};
export { LatestCiRun };
