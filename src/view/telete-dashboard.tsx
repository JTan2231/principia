import type { TeleteJobAction, TeleteJobEntry } from "./telete-job-row";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import React from "react";
import type { SidebarNavigation } from "./sidebar-toggle";
import { SidebarToggle } from "./sidebar-toggle";
import type { TeleteDashboardQueue } from "#src/shared/telete-dashboard";
import { TeleteJobRow } from "./telete-job-row";
import { hasText } from "#src/shared/text";
import { useTeleteDashboard } from "./use-telete-dashboard";

const noTab = -1;
const dashboardTitle = "Telete";
const loadingLabel = "Loading Telete queues…";
const noQueuesLabel = "No Telete queues configured.";
const unavailableQueueLabel = "Queue unavailable";

interface JobList extends TeleteJobAction {
  readonly entries: readonly TeleteJobEntry[];
  readonly title: "Active" | "Queued";
  readonly empty: string;
}

const renderJobList = ({ entries, title, empty, openSourceChat }: JobList): React.ReactNode => {
  const heading = `telete-${title.toLowerCase()}-title`;
  const jobs = entries.map(entry => <li key={`${entry.queueId}/${entry.job.id}`}>
    <TeleteJobRow entry={entry} openSourceChat={openSourceChat} />
  </li>);
  let content: React.ReactNode = <p className="telete-dashboard-status">{empty}</p>;
  if (jobs.length > 0) { content = <ul className="telete-job-list">{jobs}</ul>; }
  return <section className="telete-job-section" aria-labelledby={heading}>
    <h2 id={heading}>{title}</h2>
    {content}
  </section>;
};

const activeEntry = ({ active: job, id: queueId, repository }: DeepReadonly<TeleteDashboardQueue>): TeleteJobEntry[] => {
  if (job) { return [{ job, queueId, repository }]; }
  return [];
};

const renderQueueError = ({ error, id, repository }: DeepReadonly<TeleteDashboardQueue>): React.JSX.Element | false => {
  if (!hasText(error)) { return false; }
  const title = <strong>{unavailableQueueLabel}</strong>;
  return <div className="telete-dashboard-error" key={id} role="alert">
    <p>{title}{` · ${repository}`}</p>
    <p>{error}</p>
  </div>;
};

const renderDashboard = (result: ReturnType<typeof useTeleteDashboard>, openSourceChat: TeleteJobAction["openSourceChat"]): React.ReactNode => {
  if (result.state === "loading") { return <output className="telete-dashboard-status">{loadingLabel}</output>; }
  if (result.state === "error") { return <p className="telete-dashboard-error" role="alert">{result.error}</p>; }
  const { queues, projectError } = result.snapshot;
  if (queues.length === 0 && !hasText(projectError)) { return <p className="telete-dashboard-status">{noQueuesLabel}</p>; }
  const active = queues.flatMap(queue => activeEntry(queue));
  const queued = queues.flatMap(({ queued: jobs, id: queueId, repository }) => jobs.map(job => ({ job, queueId, repository })));
  return <>
    {hasText(projectError) && <p className="telete-dashboard-error" role="alert">{`Could not read project folders. ${projectError}`}</p>}
    {queues.map(queue => renderQueueError(queue))}
    {renderJobList({ empty: "No active jobs reported.", entries: active, openSourceChat, title: "Active" })}
    {renderJobList({ empty: "No queued jobs reported.", entries: queued, openSourceChat, title: "Queued" })}
  </>;
};

const TeleteDashboard = ({ bridge, navigation }: {
  readonly bridge: AppBridge;
  readonly navigation: SidebarNavigation & TeleteJobAction;
}): React.ReactNode => {
  const result = useTeleteDashboard(bridge);
  const heading = <div className="workspace-header-main">
    <SidebarToggle navigation={navigation} />
    <h1 className="workspace-heading" id="telete-dashboard-title">{dashboardTitle}</h1>
  </div>;
  const header = <header className="workspace-header">{heading}</header>;
  return <main className="workspace" id="telete-workspace" tabIndex={noTab} aria-labelledby="telete-dashboard-title">
    {header}
    <div className="telete-dashboard-content">{renderDashboard(result, navigation.openSourceChat)}</div>
  </main>;
};

export { TeleteDashboard };
