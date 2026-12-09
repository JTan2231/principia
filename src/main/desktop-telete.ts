import type { ActivityOrigins, ActivitySeeds } from "./managed-dashboard";
import type { AppEvent, ProjectFolder } from "#src/shared/rpc";
import type { CodexJobs } from "#src/shared/active-jobs";
import type { DeepReadonly } from "#src/shared/readonly";
import { ManagedCi } from "./managed-ci";
import type { ReportCodex } from "./managed-job-reports";
import { TeleteDashboard } from "./telete-dashboard";
import { TeleteEditor } from "./telete-editor";
import { profileRuntime } from "./profile-owner";
import { readProjectSeeds } from "./managed-dashboard";

interface DesktopTeleteOptions {
  readonly dataDirectory: string;
  readonly bundledDirectory: string;
  readonly codex: () => CodexJobs;
  readonly projects: () => Promise<readonly DeepReadonly<ProjectFolder>[]>;
  readonly project: (id: string) => Promise<string>;
  readonly reportCodex: () => ReportCodex;
  readonly publish: (event: DeepReadonly<AppEvent>) => void;
}

const desktopTelete = ({ dataDirectory, bundledDirectory, codex, project, projects, publish, reportCodex }: DesktopTeleteOptions): {
  owner: string; teleteBinary: () => Promise<string>; activity: TeleteDashboard; editor: TeleteEditor; managedCi: ManagedCi;
} => {
  const { owner, binary } = profileRuntime(dataDirectory, bundledDirectory);
  const observer: { activity?: TeleteDashboard } = {};
  const managedCi = new ManagedCi(dataDirectory, (summary) => { publish({ summary, type: "managedCiChanged" }); }, {
    activityChanged: (): void => {
      observer.activity?.linksChanged();
      observer.activity?.seedsChanged();
    },
    binary,
    owner,
    reportChanged: (report): void => { publish({ report, type: "jobReportChanged" }); },
    reportCodex,
  });
  const activity = new TeleteDashboard({
    binary,
    codex,
    dataDirectory,
    origins: async (): Promise<ActivityOrigins> => managedCi.activityOrigins(),
    owner,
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
  return { activity, editor, managedCi, owner, teleteBinary: binary };
};

export { desktopTelete };
