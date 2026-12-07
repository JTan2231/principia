import type { ActivityQueue, ActivitySlot, ActivityStatus } from "#src/shared/telete-dashboard";
import type { DeepReadonly } from "#src/shared/readonly";
import React from "react";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

const dateFormat = new Intl.DateTimeFormat([], { dateStyle: "medium", timeStyle: "medium" });
const slotTitle = "Shared slot";
const observedLabel = "Observed ";
const staleLabel = "Out of date · Last successful observation ";
const stoppedLabel = "Activity report stopped. Trying again.";
const partialLabel = "Some observations are unavailable.";
const timingLabel = "Observation details";
const unknownTimeLabel = "Time unavailable";

const observationTime = (value: number): React.JSX.Element => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) { return <span>{unknownTimeLabel}</span>; }
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>;
};

type Queues = readonly DeepReadonly<ActivityQueue>[];
type Status = DeepReadonly<ActivityStatus> | undefined;

const holderLabel = ({ currentBoot, job, stateRoot }: NonNullable<DeepReadonly<ActivitySlot["holder"]>>, queues: Queues): string => {
  const repository = queues.find(queue => queue.stateRoot === stateRoot)?.repository ?? stateRoot;
  let label = "Previous boot record";
  if (currentBoot) { label = "Held by"; }
  return `${label} ${job} · ${repository}`;
};

const slotLabel = (queues: Queues, status: Status, stopped: boolean): string => {
  const slot = status?.slot;
  if (slot?.holder) { return holderLabel(slot.holder, queues); }
  if (slot) { return "Free"; }
  if (!stopped && (!status || status.phase === "observing")) { return "Waiting for observation"; }
  return "Unavailable";
};

const sharedSlot = (queues: Queues, status: Status, stopped: boolean): React.JSX.Element => {
  const slot = status?.slot;
  return <section className="telete-shared-slot" aria-labelledby="telete-shared-slot-title">
    <h2 id="telete-shared-slot-title">{slotTitle}</h2>
    <p>{slotLabel(queues, status, stopped)}</p>
    {slot && <p className="telete-dashboard-status">{observedLabel}{observationTime(slot.observedAt)}</p>}
  </section>;
};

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

const observationDetails = (queues: Queues, status: Status): React.JSX.Element | false => {
  const { firstRecordMs, completedMs, startupMs } = status?.timing ?? {};
  const entries = queues.map(queue => <li key={queue.id}>
    <strong>{queue.repository}</strong>
    <span>{`Read duration ${queue.readDurationMs} ms · Observed `}{observationTime(queue.observedAt)}</span>
  </li>);
  if (!isDefined(firstRecordMs) && !isDefined(completedMs) && !isDefined(startupMs) && entries.length === 0) { return false; }
  return <details className="telete-observation-details">
    <summary>{timingLabel}</summary>
    {isDefined(startupMs) && <p>{`Account observer setup · ${Math.round(startupMs)} ms`}</p>}
    {isDefined(firstRecordMs) && <p>{`Time to first account record · ${Math.round(firstRecordMs)} ms`}</p>}
    {isDefined(completedMs) && <p>{`Account report duration · ${Math.round(completedMs)} ms`}</p>}
    {entries.length > 0 && <ul>{entries}</ul>}
  </details>;
};

export { activityWarnings, observationDetails, observationTime, sharedSlot };
