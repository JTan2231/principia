import { activityWarnings, codexWarning, processWarning } from "./telete-observation";
import type { AppBridge } from "#src/shared/rpc";
import React from "react";
import type { SidebarNavigation } from "./sidebar-toggle";
import { SidebarToggle } from "./sidebar-toggle";
import type { TeleteJobAction } from "./telete-job-row";
import { TeleteJobRow } from "./telete-job-row";
import { activeJobs } from "./active-job-tree";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import { useTeleteDashboard } from "./use-telete-dashboard";

const noTab = -1;
const loadingLabel = "Checking active jobs…";
const emptyLabel = "No active jobs.";
const loading = <output className="telete-dashboard-status">{loadingLabel}</output>;

const renderDashboard = ({ snapshot, error }: ReturnType<typeof useTeleteDashboard>, openSourceChat: TeleteJobAction["openSourceChat"]): React.JSX.Element => {
  if (!snapshot) {
    if (hasText(error)) { return <p className="telete-dashboard-error" role="alert">{error}</p>; }
    return loading;
  }
  const { codex, processes, queues, status } = snapshot;
  const jobs = activeJobs(snapshot, hasText(error));
  const pending = status.phase === "observing" || (typeof processes.observedAt !== "number" && !hasText(processes.error));
  const complete = status.phase === "complete" && ![processes.error, codex.error, error, ...queues.map(queue => queue.error)].some(value => hasText(value));
  return <>
    {activityWarnings(queues, status, error)}
    {codexWarning(codex)}
    {processWarning(processes)}
    {pending && !hasText(error) && loading}
    {jobs.length === 0 && !pending && complete && <p className="telete-dashboard-status">{emptyLabel}</p>}
    {jobs.length > 0 && <ul className="telete-job-list" aria-label="Active jobs">
      {jobs.map(node => <TeleteJobRow key={node.id} node={node} openSourceChat={openSourceChat} />)}
    </ul>}
  </>;
};

const TeleteDashboard = ({ bridge, navigation }: {
  readonly bridge: AppBridge;
  readonly navigation: SidebarNavigation & TeleteJobAction;
}): React.JSX.Element => {
  const result = useTeleteDashboard(bridge);
  const heading = <div className="workspace-header-main">
    <SidebarToggle navigation={navigation} />
    <h1 className="workspace-heading" id="telete-dashboard-title">{labels.telete}</h1>
  </div>;
  const header = <header className="workspace-header">{heading}</header>;
  return <main className="workspace" id="telete-workspace" tabIndex={noTab} aria-labelledby="telete-dashboard-title">
    {header}
    <div className="telete-dashboard-content">{renderDashboard(result, navigation.openSourceChat)}</div>
  </main>;
};

export { TeleteDashboard };
