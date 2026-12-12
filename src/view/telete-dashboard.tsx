import { RemoteJobs, useDesktop } from "#devices/view";
import { activityWarnings, codexWarning, processWarning } from "./telete-observation";
import type { AppBridge } from "#src/shared/rpc";
import type { JobTitleSource } from "./use-active-job-titles";
import React from "react";
import type { SidebarNavigation } from "./sidebar-toggle";
import { SidebarToggle } from "./sidebar-toggle";
import type { TeleteJobAction } from "./telete-job-row";
import { TeleteJobRow } from "./telete-job-row";
import { activeJobs } from "./active-job-tree";
import { hasText } from "#src/shared/text";
import { useActiveJobTitles } from "./use-active-job-titles";
import { useTeleteDashboard } from "./use-telete-dashboard";

const title = "Active jobs";
const noTab = -1;
const loadingLabel = "Checking active jobs…";
const emptyLabel = "No active jobs.";
const loading = <output className="telete-dashboard-status">{loadingLabel}</output>;

const renderDashboard = (
  { snapshot, error }: ReturnType<typeof useTeleteDashboard>,
  titles: ReadonlyMap<string, string>,
  openSourceChat: TeleteJobAction["openSourceChat"],
): React.JSX.Element => {
  if (!snapshot) {
    if (hasText(error)) { return <p className="telete-dashboard-error" role="alert">{error}</p>; }
    return loading;
  }
  const { codex, processes, queues, status } = snapshot;
  const jobs = activeJobs(snapshot, hasText(error), titles);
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

const TeleteDashboard = ({ bridge, navigation, ...titleSource }: JobTitleSource & {
  readonly bridge: AppBridge;
  readonly navigation: SidebarNavigation & TeleteJobAction;
}): React.JSX.Element => {
  const desktop = useDesktop();
  const result = useTeleteDashboard(bridge);
  const titles = useActiveJobTitles(bridge, result.snapshot, titleSource);
  const heading = <div className="workspace-header-main">
    <SidebarToggle navigation={navigation} />
    <h1 className="workspace-heading" id="telete-dashboard-title">{title}</h1>
  </div>;
  const header = <header className="workspace-header">{heading}</header>;
  return <main className="workspace" id="telete-workspace" tabIndex={noTab} aria-labelledby="telete-dashboard-title">
    {header}
    <div className="telete-dashboard-content">
      <RemoteJobs open={navigation.openSourceChat} />
      {desktop && renderDashboard(result, titles, navigation.openSourceChat)}
    </div>
  </main>;
};

export { TeleteDashboard };
