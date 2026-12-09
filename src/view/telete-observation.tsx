import type { ActivityQueue, ActivityStatus } from "#src/shared/telete-dashboard";
import type { CodexJobs, ProcessObservation } from "#src/shared/active-jobs";
import type { DeepReadonly } from "#src/shared/readonly";
import React from "react";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

const dateFormat = new Intl.DateTimeFormat([], { dateStyle: "medium", timeStyle: "medium" });
const staleLabel = "Out of date · Last successful observation ";
const stoppedLabel = "Activity report stopped. Trying again.";
const partialLabel = "Some observations are unavailable.";
const unknownTimeLabel = "Time unavailable";

const observationTime = (value: number): React.JSX.Element => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) { return <span>{unknownTimeLabel}</span>; }
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>;
};

type Queues = readonly DeepReadonly<ActivityQueue>[];
type Status = DeepReadonly<ActivityStatus> | undefined;

const activityWarnings = (queues: Queues, status: Status, connectionError?: string): React.JSX.Element => {
  const errors = status?.errors.map(error => <p className="telete-dashboard-error" key={error}>{error}</p>);
  const queueErrors = queues.filter(queue => hasText(queue.error)).map(({ error, id, lastSuccessAt, repository }) => <div className="telete-dashboard-error" key={id}>
    <p><strong>{repository}</strong>{` · ${error}`}</p>
    {isDefined(lastSuccessAt) && <p>{staleLabel}{observationTime(lastSuccessAt)}</p>}
  </div>);
  return <div className="telete-observation-warnings" aria-live="polite">
    {hasText(connectionError) && <p className="telete-dashboard-error">{`Activity report stopped · ${connectionError}`}</p>}
    {status?.phase === "stopped" && <p className="telete-dashboard-error">{stoppedLabel}</p>}
    {status?.phase === "partial" && <p className="telete-dashboard-error">{partialLabel}</p>}
    {errors}
    {queueErrors}
  </div>;
};

const lastObserved = " · Last observed ";
const processWarning = ({ error, observedAt }: DeepReadonly<ProcessObservation>): React.JSX.Element | false => hasText(error) &&
  <output className="telete-dashboard-error">
    {`Agent processes · ${error}`}
    {isDefined(observedAt) && <>{lastObserved}{observationTime(observedAt)}</>}
  </output>;

const offlineLabel = "Codex App Server is offline.";
const codexWarning = ({ error, pid }: CodexJobs): React.JSX.Element | false => {
  if (hasText(error)) {
    return <output className="telete-dashboard-error">{`Codex App Server · ${error}`}</output>;
  }
  return !isDefined(pid) && <output className="telete-dashboard-status">{offlineLabel}</output>;
};

export { activityWarnings, codexWarning, observationTime, processWarning };
