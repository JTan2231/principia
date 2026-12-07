import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type { AppEvent, ProjectFolder } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import { ManagedCi } from "./managed-ci";
import type { ReportCodex } from "./managed-job-reports";
import { TeleteDashboard } from "./telete-dashboard";
import { TeleteEditor } from "./telete-editor";
import { readProjectSeeds } from "./managed-dashboard";
import { teleteRuntime } from "./telete-runtime";

interface DesktopTeleteOptions {
  readonly dataDirectory: string;
  readonly bundledDirectory: string;
  readonly projects: () => Promise<readonly DeepReadonly<ProjectFolder>[]>;
  readonly project: (id: string) => Promise<string>;
  readonly reportCodex: () => ReportCodex;
  readonly publish: (event: DeepReadonly<AppEvent>) => void;
}

const desktopTelete = ({ dataDirectory, bundledDirectory, project, projects, publish, reportCodex }: DesktopTeleteOptions): {
  activity: TeleteDashboard; editor: TeleteEditor; managedCi: ManagedCi;
} => {
  const binary = async (): Promise<string> => teleteRuntime(dataDirectory, bundledDirectory);
  const observer: { activity?: TeleteDashboard } = {};
  const managedCi = new ManagedCi(dataDirectory, (summary) => { publish({ summary, type: "managedCiChanged" }); }, {
    activityChanged: (): void => {
      observer.activity?.linksChanged();
      observer.activity?.seedsChanged();
    },
    binary,
    reportChanged: (report): void => { publish({ report, type: "jobReportChanged" }); },
    reportCodex,
  });
  const activity = new TeleteDashboard({
    binary,
    dataDirectory,
    origins: async (): Promise<ActivityOrigins> => managedCi.activityOrigins(),
    projects: async (): Promise<ActivitySeeds> => readProjectSeeds(await projects()),
    publish: (update): void => { publish({ type: "teleteActivityChanged", update }); },
    saved: async (): Promise<ActivitySeeds> => managedCi.activitySeeds(),
  });
  observer.activity = activity;
  const editor = new TeleteEditor({
    binary,
    project,
    publish: (run): void => { publish({ run, type: "teleteDryRunChanged" }); },
  });
  return { activity, editor, managedCi };
};

export { desktopTelete };
