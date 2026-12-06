import { useCallback, useEffect, useState } from "react";
import type { ManagedCiAction, ManagedCiOptions, ManagedCiSummary } from "../shared/managed-ci";
import type { AppBridge } from "../shared/rpc";
import { messageFor } from "./feed";
import { ciNeedsAttention } from "./managed-ci";

export function useManagedCi(
  bridge: AppBridge, ready: boolean, threadId?: string,
  projectId?: string | null, draftName?: string,
) {
  const [runs, setRuns] = useState(() => new Map<string, ManagedCiSummary>());
  const [readError, setReadError] = useState<string>();
  const [preview, setPreview] = useState<{ key: string; options: ManagedCiOptions | null; error?: string }>();
  const [retry, setRetry] = useState(0);
  const refreshPreview = useCallback(() => setRetry(value => value + 1), []);
  const key = draftName && threadId && projectId ? `${threadId}/${draftName}/${projectId}` : undefined;

  useEffect(() => {
    let active = true;
    const unsubscribe = bridge.subscribe(event => {
      if (!active || event.type !== "managedCiChanged") return;
      const { summary } = event;
      setRuns(previous => new Map(previous).set(summary.clientId, summary));
    });
    void bridge.listManagedCi().then(starting => {
      // Keep a live update that arrived while the persisted list was loading.
      if (active) setRuns(previous => new Map([...starting.map(entry => [entry.clientId, entry] as const), ...previous]));
    }, (error: unknown) => {
      if (active) setReadError(messageFor(error));
    });
    return () => { active = false; unsubscribe(); };
  }, [bridge]);

  useEffect(() => {
    let active = true;
    if (key && ready && projectId) {
      void bridge.getManagedCiOptions({ projectId }).then(options => {
        if (active) setPreview({ key, options });
      }, (error: unknown) => {
        if (active) setPreview({ key, options: null, error: messageFor(error) });
      });
    }
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new review reads any project configuration changes.
  }, [bridge, key, projectId, ready, retry]);

  const act = useCallback((entry: ManagedCiSummary, action: ManagedCiAction, revision?: string) =>
    bridge.managedCiAction({ threadId: entry.threadId, clientId: entry.clientId, action, revision }), [bridge]);
  const entries = [...runs.values()];
  const current = preview?.key === key ? preview : undefined;
  return {
    runs: entries.filter(entry => entry.threadId === threadId).toSorted((left, right) => right.created - left.created),
    attention: new Set(entries.filter(entry => ciNeedsAttention(entry)).map(entry => entry.threadId)),
    options: current?.options ?? null, error: current?.error, loading: Boolean(key && ready && !current),
    readError, refreshPreview, act,
  };
}
