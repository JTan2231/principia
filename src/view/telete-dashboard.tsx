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

interface JobPosition {
  readonly top: number;
  readonly offset: number;
  readonly jobs: readonly (string | undefined)[];
}
type JobPane = Readonly<Pick<HTMLDivElement, "getBoundingClientRect" | "querySelectorAll" | "scrollTop">>;
type JobRow = Readonly<Pick<HTMLElement, "getBoundingClientRect">> & { readonly dataset: Readonly<DOMStringMap> };

const jobPosition = (element: JobPane): JobPosition => {
  const { top } = element.getBoundingClientRect();
  const rows = [...element.querySelectorAll<HTMLElement>("[data-job-id]")];
  const index = rows.findIndex((row: JobRow) => row.getBoundingClientRect().bottom > top);
  const offset = (rows[index]?.getBoundingClientRect().top ?? top) - top;
  const step = 1;
  const jobs = [index, index + step, index - step].map(item => rows[item]?.dataset.jobId);
  return { jobs, offset, top: element.scrollTop };
};

const jobTop = (element: JobPane, position: JobPosition): number => {
  const rows = [...element.querySelectorAll<HTMLElement>("[data-job-id]")];
  const byId = new Map(rows.map((row: JobRow) => [row.dataset.jobId, row]));
  const row = position.jobs.map(id => byId.get(id)).find(Boolean);
  if (!row) { return position.top; }
  return element.scrollTop + row.getBoundingClientRect().top - element.getBoundingClientRect().top - position.offset;
};

const useJobPosition = (savedRef: React.RefObject<JobPosition | false>, ready: boolean): {
  readonly pane: React.RefObject<HTMLDivElement | null>;
  readonly remember: () => void;
} => {
  const pane = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef(true);
  const remember = React.useCallback(() => {
    const element = pane.current;
    if (!element) { return; }
    pending.current = false;
    savedRef.current = jobPosition(element);
  }, [savedRef]);
  React.useLayoutEffect(() => {
    const element = pane.current;
    const position = savedRef.current;
    // The local monitor and the connected devices update their rows independently.
    const changes = new globalThis.MutationObserver(remember);
    if (ready && element) {
      if (pending.current && position !== false) { element.scrollTop = jobTop(element, position); }
      remember();
      changes.observe(element, { characterData: true, childList: true, subtree: true });
    }
    return (): void => { changes.disconnect(); };
  }, [ready, remember, savedRef]);
  return { pane, remember };
};

const dashboardPending = ({ snapshot, error }: ReturnType<typeof useTeleteDashboard>): boolean => {
  if (hasText(error)) { return false; }
  if (!snapshot) { return true; }
  const { processes, status } = snapshot;
  return status.phase === "observing" || (typeof processes.observedAt !== "number" && !hasText(processes.error));
};

const renderDashboard = (
  result: ReturnType<typeof useTeleteDashboard>,
  titles: ReadonlyMap<string, string>,
  openSourceChat: TeleteJobAction["openSourceChat"],
): React.JSX.Element => {
  const { snapshot, error } = result;
  if (!snapshot) {
    if (hasText(error)) { return <p className="telete-dashboard-error" role="alert">{error}</p>; }
    return loading;
  }
  const { codex, processes, queues, status } = snapshot;
  const jobs = activeJobs(snapshot, hasText(error), titles);
  const pending = dashboardPending(result);
  const complete = status.phase === "complete" && ![processes.error, codex.error, error, ...queues.map(queue => queue.error)].some(value => hasText(value));
  return <>
    {activityWarnings(queues, status, error)}
    {codexWarning(codex)}
    {processWarning(processes)}
    {pending && loading}
    {jobs.length === 0 && !pending && complete && <p className="telete-dashboard-status">{emptyLabel}</p>}
    {jobs.length > 0 && <ul className="telete-job-list" aria-label="Active jobs">
      {jobs.map(node => <TeleteJobRow key={node.id} node={node} openSourceChat={openSourceChat} />)}
    </ul>}
  </>;
};

type DashboardProps = JobTitleSource & {
  readonly bridge: AppBridge;
  readonly navigation: SidebarNavigation & TeleteJobAction;
};

const TeleteDashboard = ({ bridge, navigation, savedRef, ...titleSource }: DashboardProps & { readonly savedRef: React.RefObject<JobPosition | false> }): React.JSX.Element => {
  const desktop = useDesktop();
  const result = useTeleteDashboard(bridge);
  const titles = useActiveJobTitles(bridge, result.snapshot, titleSource);
  const { pane, remember } = useJobPosition(savedRef, !desktop || !dashboardPending(result));
  const heading = <div className="workspace-header-main">
    <SidebarToggle navigation={navigation} />
    <h1 className="workspace-heading" id="telete-dashboard-title">{title}</h1>
  </div>;
  const header = <header className="workspace-header">{heading}</header>;
  return <main className="workspace" id="telete-workspace" tabIndex={noTab} aria-labelledby="telete-dashboard-title">
    {header}
    <div className="telete-dashboard-content" ref={pane} onScroll={remember}>
      <RemoteJobs open={navigation.openSourceChat} />
      {desktop && renderDashboard(result, titles, navigation.openSourceChat)}
    </div>
  </main>;
};

export { type DashboardProps, type JobPosition, TeleteDashboard };
