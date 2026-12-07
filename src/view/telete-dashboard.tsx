import type { ActivityQueue, ActivityQueueData } from "#src/shared/telete-dashboard";
import type { TeleteJobAction, TeleteJobActions } from "./telete-job-row";
import { actionRow, jobRow, releaseRow } from "./telete-rows";
import { activityWarnings, observationDetails, sharedSlot } from "./telete-observation";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import React from "react";
import type { SidebarNavigation } from "./sidebar-toggle";
import { SidebarToggle } from "./sidebar-toggle";
import { TeleteJobRow } from "./telete-job-row";
import type { TeleteRowData } from "./telete-rows";
import { hasText } from "#src/shared/text";
import { useTeleteDashboard } from "./use-telete-dashboard";

const noTab = -1;
const dashboardTitle = "Telete Activity";
const firstReportLabel = "Waiting for the first activity report…";
const emptyLabel = "No activity reported.";

type Queues = readonly DeepReadonly<ActivityQueue>[];

interface RowEntry {
  readonly queue: DeepReadonly<ActivityQueue>;
  readonly row: TeleteRowData;
}

interface Section extends TeleteJobActions {
  readonly id: string;
  readonly title: string;
  readonly queues: Queues;
  readonly stopped: boolean;
  readonly orderByUpdate?: boolean;
}

const activitySection = (
  { id, title, queues, stopped, openSourceChat, dismissTeleteAttention, orderByUpdate = false }: Section,
  rowsFor: (data: DeepReadonly<ActivityQueueData>, stateRoot: string) => readonly TeleteRowData[],
): React.JSX.Element | false => {
  const entries = queues.flatMap(queue => {
    if (!queue.data) { return []; }
    return rowsFor(queue.data, queue.stateRoot).map((row): RowEntry => ({ queue, row }));
  });
  if (orderByUpdate) { entries.sort((left, right) => (right.row.updatedAt ?? 0) - (left.row.updatedAt ?? 0)); }
  const rows = entries.map(({ queue, row }) => <li key={`${queue.id}/${row.id}`}>
    <TeleteJobRow row={row} repository={queue.repository} stale={stopped || hasText(queue.error)} showDate={orderByUpdate}
      openSourceChat={openSourceChat} dismissTeleteAttention={dismissTeleteAttention} />
  </li>);
  return rows.length > 0 && <section key={id} className="telete-job-section" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    <ul className="telete-job-list">{rows}</ul>
  </section>;
};

const compareQueues = (left: DeepReadonly<ActivityQueue>, right: DeepReadonly<ActivityQueue>): number =>
  left.repository.localeCompare(right.repository) || left.id.localeCompare(right.id);

const renderSections = (queues: Queues, stopped: boolean, actions: TeleteJobActions): readonly (React.JSX.Element | false)[] => {
  const source = { ...actions, queues, stopped };
  return [
    activitySection({ ...source, id: "telete-attention-title", title: "Needs attention" }, (data, stateRoot) =>
      data.attention.filter(action => action.dismissed !== true).map(action => actionRow(action, stateRoot))),
    activitySection({ ...source, id: "telete-running-title", title: "Running" }, data => data.running.map(job => jobRow(job, data.attention))),
    activitySection({ ...source, id: "telete-waiting-title", title: "Waiting" }, data => data.waiting.map(job => jobRow(job, data.attention))),
    activitySection({ ...source, id: "telete-outcomes-title", orderByUpdate: true, title: "Recent outcomes" }, data => data.recentOutcomes.map(job => jobRow(job, data.attention))),
    activitySection({ ...source, id: "telete-releases-title", title: "Shared releases" }, data => data.releases.map(release => releaseRow(release))),
  ];
};

const renderDashboard = ({ snapshot, error }: ReturnType<typeof useTeleteDashboard>, actions: TeleteJobActions): React.JSX.Element => {
  const { status } = snapshot ?? {};
  const queues = snapshot?.queues.toSorted((left, right) => compareQueues(left, right)) ?? [];
  const stopped = hasText(error) || status?.phase === "stopped";
  const sections = renderSections(queues, stopped, actions);
  const isEmpty = !sections.some(Boolean);
  return <>
    {sharedSlot(queues, status, stopped)}
    {activityWarnings(queues, status, error)}
    {isEmpty && !stopped && (!status || status.phase === "observing") &&
      <output className="telete-dashboard-status">{firstReportLabel}</output>}
    {isEmpty && !stopped && status?.phase === "complete" && !queues.some(queue => hasText(queue.error)) &&
      <p className="telete-dashboard-status">{emptyLabel}</p>}
    {sections}
    {observationDetails(queues, status)}
  </>;
};

const TeleteDashboard = ({ bridge, navigation }: {
  readonly bridge: AppBridge;
  readonly navigation: SidebarNavigation & TeleteJobAction;
}): React.JSX.Element => {
  const result = useTeleteDashboard(bridge);
  const actions = { dismissTeleteAttention: result.dismissTeleteAttention, openSourceChat: navigation.openSourceChat };
  const heading = <div className="workspace-header-main">
    <SidebarToggle navigation={navigation} />
    <h1 className="workspace-heading" id="telete-dashboard-title">{dashboardTitle}</h1>
  </div>;
  const header = <header className="workspace-header">{heading}</header>;
  return <main className="workspace" id="telete-workspace" tabIndex={noTab} aria-labelledby="telete-dashboard-title">
    {header}
    <div className="telete-dashboard-content">{renderDashboard(result, actions)}</div>
  </main>;
};

export { TeleteDashboard };
