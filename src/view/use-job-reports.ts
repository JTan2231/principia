import { useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JobReportState } from "#src/shared/managed-ci";
import { messageFor } from "./feed";

type JobReportSnapshot = DeepReadonly<JobReportState>;

interface JobReports {
  readonly reports: ReadonlyMap<string, JobReportSnapshot>;
  readonly readError?: string;
  readonly start: AppBridge["startJobReport"];
  readonly respond: AppBridge["respondToJobReportApproval"];
}

const useJobReports = (bridge: AppBridge): JobReports => {
  const [reports, setReports] = useState<JobReports["reports"]>(() => new Map());
  const [readError, setReadError] = useState<string>();
  useEffect(() => {
    let active = true;
    const unsubscribe = bridge.subscribe(event => {
      if (!active || event.type !== "jobReportChanged") { return; }
      const { report } = event;
      setReports(previous => new Map(previous).set(report.clientId, report));
    });
    const readReports = async (): Promise<void> => {
      try {
        const saved = await bridge.listJobReports();
        if (active) {
          setReports(previous => new Map([...saved.map((report: JobReportSnapshot) => [report.clientId, report] as const), ...previous]));
        }
      } catch (error) {
        if (active) { setReadError(messageFor(error)); }
      }
    };
    void readReports();
    return (): void => { active = false; unsubscribe(); };
  }, [bridge]);

  return { readError, reports, respond: bridge.respondToJobReportApproval, start: bridge.startJobReport };
};

export { type JobReports, type JobReportSnapshot, useJobReports };
