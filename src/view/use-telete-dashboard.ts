import type { TeleteAttentionDismissal, TeleteDashboardSnapshot, TeleteDashboardUpdate } from "#src/shared/telete-dashboard";
import { useCallback, useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import { messageFor } from "./feed";

type Snapshot = DeepReadonly<TeleteDashboardSnapshot>;
type Update = DeepReadonly<TeleteDashboardUpdate>;
interface DashboardResult {
  readonly snapshot?: Snapshot;
  readonly error?: string;
}

const snapshots = new WeakMap<AppBridge, Snapshot>();
const subscriptionIdWordCount = 4;

const mergeUpdate = (snapshot: Snapshot, update: Update): Snapshot => {
  if (update.sequence <= snapshot.sequence) { return snapshot; }
  const { queue, removed, sequence, status } = update;
  let { queues } = snapshot;
  if (queue || removed) {
    queues = queues.filter(entry => entry.id !== queue?.id && removed?.includes(entry.id) !== true);
    if (queue) { queues = [...queues, queue]; }
  }
  return { queues, sequence, status: status ?? snapshot.status };
};

const closeActivity = async (bridge: AppBridge, subscriptionId: string): Promise<void> => {
  try {
    await bridge.closeTeleteActivity({ subscriptionId });
  } catch {
    // The main process stops observation on quit if the connection is gone.
  }
};

const subscribe = (bridge: AppBridge, onResult: (result: DashboardResult) => void): (() => void) => {
  const subscriptionId = globalThis.crypto.getRandomValues(new Uint32Array(subscriptionIdWordCount)).join("-");
  const state: { active: boolean; opening: boolean; latest?: Snapshot; pending: Update[] } =
    { active: true, opening: true, pending: [] };
  const display = (snapshot: Snapshot): void => {
    if (snapshot === state.latest) { return; }
    state.latest = snapshot;
    snapshots.set(bridge, snapshot);
    onResult({ snapshot });
  };
  const unsubscribe = bridge.subscribe(event => {
    if (event.type !== "teleteActivityChanged") { return; }
    if (state.latest) {
      display(mergeUpdate(state.latest, event.update));
    } else if (state.opening) {
      state.pending.push(event.update);
    }
  });
  const showStartingSnapshot = (starting: Snapshot): void => {
    let snapshot = starting;
    for (const update of state.pending) { snapshot = mergeUpdate(snapshot, update); }
    if (state.active) { display(snapshot); }
  };
  const open = async (): Promise<void> => {
    try {
      showStartingSnapshot(await bridge.openTeleteActivity({ subscriptionId }));
    } catch (error) {
      if (state.active) { onResult({ error: messageFor(error), snapshot: snapshots.get(bridge) }); }
      void closeActivity(bridge, subscriptionId);
    }
    state.opening = false;
    state.pending.length = 0;
    if (!state.active) { void closeActivity(bridge, subscriptionId); }
  };
  void open();
  return (): void => {
    state.active = false;
    unsubscribe();
    if (!state.opening) { void closeActivity(bridge, subscriptionId); }
  };
};

const useTeleteDashboard = (bridge: AppBridge): DashboardResult & Pick<AppBridge, "dismissTeleteAttention"> => {
  const [result, setResult] = useState<DashboardResult>(() => ({ snapshot: snapshots.get(bridge) }));
  useEffect(() => subscribe(bridge, setResult), [bridge]);
  const dismissTeleteAttention = useCallback(async (target: Readonly<TeleteAttentionDismissal>): Promise<void> => {
    await bridge.dismissTeleteAttention(target);
    const { jobId, kind, stateRoot } = target;
    // The view can close its subscription while the dismissal saves.
    const cached = snapshots.get(bridge);
    if (cached?.queues.some(queue => queue.stateRoot === stateRoot &&
      queue.data?.attention.some(action => action.dismissed !== true && action.jobId === jobId && action.kind === kind) === true) === true) {
      snapshots.delete(bridge);
    }
  }, [bridge]);
  return { ...result, dismissTeleteAttention };
};

export { useTeleteDashboard };
