import { initialRevision, nextRevision } from "./revision";
import type { ManagedCiOptions, ManagedCiSummary } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { ManagedCiAction } from "#src/shared/managed-ci";
import { useCallback, useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import { ciNeedsAttention } from "./managed-ci";
import { messageFor } from "./feed";

interface ManagedCiResult {
  readonly act: (entry: ManagedCiSummary, action: ManagedCiAction, revision?: string) => Promise<void>;
  readonly attention: ReadonlySet<string>;
  readonly error: string | undefined;
  readonly loading: boolean;
  readonly options: ManagedCiOptions | null;
  readonly readError: string | undefined;
  readonly refreshPreview: () => void;
  readonly runs: readonly ManagedCiSummary[];
}

const useManagedCi = (
  bridge: AppBridge, ready: boolean, threadId?: string,
  projectId?: string | null, draftName?: string,
)  : ManagedCiResult => {
  const [runs, setRuns] = useState<ReadonlyMap<string, ManagedCiSummary>>(() => new Map());
const [readError, setReadError] = useState<string>();
const [preview, setPreview] = useState<{ readonly key: string; readonly options: ManagedCiOptions | null; readonly error?: string }>();
const [retry, setRetry] = useState(initialRevision);
const refreshPreview = useCallback(() =>{  setRetry(nextRevision); }, []);
const key = hasText(draftName) && hasText(threadId) && hasText(projectId) ? `${threadId}/${draftName}/${projectId}` : undefined;

  useEffect(() => {
    let active = true;
    const unsubscribe = bridge.subscribe(event => {
      if (!active || event.type !== "managedCiChanged") {return;}
      const { summary } = event;
      setRuns(previous => new Map(previous).set(summary.clientId, summary));
    });
    void bridge.listManagedCi().then(starting => {
      // Keep a live update that arrived while the persisted list was loading.
      if (active) {setRuns(previous => new Map([...starting.map(entry => [entry.clientId, entry] as const), ...previous]));}
    }, (error: unknown) => {
      if (active) {setReadError(messageFor(error));}
    });
    return (): void => { active = false; unsubscribe(); };
  }, [bridge]);

  useEffect(() => {
    let active = true;
    if (hasText(key) && ready && hasText(projectId)) {
      void bridge.getManagedCiOptions({ projectId }).then(options => {
        if (active) {setPreview({ key, options });}
      }, (error: unknown) => {
        if (active) {setPreview({ key, options: null, error: messageFor(error) });}
      });
    }
    return (): void => { active = false; };
  }, [bridge, key, projectId, ready, retry]);

  const act = useCallback( async (entry: ManagedCiSummary, action: ManagedCiAction, revision?: string) =>
    bridge.managedCiAction({ action, clientId: entry.clientId, revision, threadId: entry.threadId }), [bridge]);
const entries = [...runs.values()];
const current = preview?.key === key ? preview : undefined;
  return {
    act,
    attention: new Set(entries.filter(entry => ciNeedsAttention(entry)).map(entry => entry.threadId)),
    error: current?.error,
    loading: Boolean(hasText(key) && ready && !current),
    options: current?.options ?? null,
    readError,
    refreshPreview,
    runs: entries.filter(entry => entry.threadId === threadId).toSorted((left, right) => right.created - left.created),
  };
};

export { useManagedCi };
