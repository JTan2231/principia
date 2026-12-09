import type { ManagedCiOptions, ManagedCiSummary } from "./snapshots";
import { useCallback, useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { JobReports } from "./use-job-reports";
import type { Lifetime } from "./use-async-request";
import type { ManagedCiAction } from "#src/shared/managed-ci";
import { ciNeedsAttention } from "./managed-ci";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { useAsyncRequest } from "./use-async-request";
import { useJobReports } from "./use-job-reports";

interface ManagedCiResult {
  readonly act: (entry: ManagedCiSummary, action: ManagedCiAction, revision?: string) => Promise<void>;
  readonly attention: ReadonlySet<string>;
  readonly runList: RunList;
  readonly error?: string;
  readonly jobReports: JobReports;
  readonly loading: boolean;
  readonly options?: ManagedCiOptions | null;
  readonly readError: string | undefined;
  readonly refreshPreview: () => void;
  readonly runs: readonly ManagedCiSummary[];
}

type ManagedRuns = Readonly<ReadonlyMap<string, ManagedCiSummary>>;
interface RunList { readonly runs: ManagedRuns; readonly loaded: boolean; readonly readError?: string; }
const useRuns = (bridge: AppBridge): RunList => {
  const [runs, setRuns] = useState<ManagedRuns>(() => new Map());
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState<string>();
  useEffect(() => {
    let active = true;
    const unsubscribe = bridge.subscribe(event => {
      if (!active || event.type !== "managedCiChanged") { return; }
      const { summary } = event;
      setRuns(previous => new Map(previous).set(summary.clientId, summary));
    });
    const readStartingRuns = async (): Promise<void> => {
      try {
        const starting = await bridge.listManagedCi();

        // Keep a live update that arrived while the persisted list was loading.
        if (active) {
          setRuns(previous => new Map([...starting.map((entry: ManagedCiSummary) => [entry.clientId, entry] as const), ...previous]));
          setLoaded(true);
        }
      } catch (error) {
        if (active) { setReadError(messageFor(error)); }
      }
    };
    void readStartingRuns();
    return (): void => { active = false; unsubscribe(); };
  }, [bridge]);

  return { loaded, readError, runs };
};

interface PreviewInput {
  readonly implementationComplete: boolean;
  readonly ready: boolean;
  readonly threadId?: string;
  readonly projectId?: string | null;
  readonly draftName?: string;
}
interface Preview { readonly key: string; readonly options?: ManagedCiOptions | null; readonly error?: string; }

const previewKey = ({ draftName, threadId, projectId, implementationComplete }: PreviewInput): string => {
  if (!implementationComplete && hasText(draftName) && hasText(threadId) && hasText(projectId)) { return JSON.stringify([threadId, draftName, projectId]); }
  return "";
};

const usePreview = (bridge: AppBridge, input: PreviewInput): Pick<ManagedCiResult, "error" | "loading" | "options" | "refreshPreview"> => {
  const key = previewKey(input);
  const { projectId, ready } = input;
  const [preview, setPreview] = useState<Preview>();
  const load = useCallback(async (signal: Lifetime): Promise<void> => {
    if (!hasText(projectId) || !key || !ready) { return; }
    try {
      const options = await bridge.getManagedCiOptions({ projectId });
      if (!signal.aborted) { setPreview({ key, options }); }
    } catch (error) {
      if (!signal.aborted) { setPreview({ error: messageFor(error), key }); }
    }
  }, [bridge, key, projectId, ready]);
  const refreshPreview = useAsyncRequest(Boolean(key) && ready, load);
  if (preview?.key === key) {
    return { error: preview.error, loading: false, options: preview.options, refreshPreview };
  }
  return { loading: Boolean(key) && ready, refreshPreview };
};

const useManagedCi = (bridge: AppBridge, input: PreviewInput): ManagedCiResult => {
  const runList = useRuns(bridge);
  const { runs, readError } = runList;
  const preview = usePreview(bridge, input);
  const jobReports = useJobReports(bridge);
  const act = useCallback(async (entry: ManagedCiSummary, action: ManagedCiAction, revision?: string) =>
    bridge.managedCiAction({ action, clientId: entry.clientId, revision, threadId: entry.threadId }), [bridge]);
  const entries = [...runs.values()];
  return {
    ...preview, act,
    attention: new Set(entries.filter(entry => ciNeedsAttention(entry)).map(entry => entry.threadId)),
    jobReports, readError, runList, runs: entries.filter(entry => entry.threadId === input.threadId).toSorted((left, right) => right.created - left.created),
  };
};

export { type RunList, useManagedCi };
