import { useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteDashboardSnapshot } from "#src/shared/telete-dashboard";
import { messageFor } from "./feed";

type DashboardResult =
  | { readonly state: "loading"; }
  | { readonly state: "error"; readonly error: string; }
  | { readonly state: "ready"; readonly snapshot: DeepReadonly<TeleteDashboardSnapshot>; };

const pollInterval = 5000;

const useTeleteDashboard = (bridge: AppBridge): DashboardResult => {
  const [result, setResult] = useState<DashboardResult>({ state: "loading" });
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof globalThis.setTimeout> | false = false;
    const refresh = async (): Promise<void> => {
      try {
        const snapshot = await bridge.listTeleteQueues();
        if (active) { setResult({ snapshot, state: "ready" }); }
      } catch (error) {
        if (active) { setResult({ error: messageFor(error), state: "error" }); }
      }
      if (active) {
        timer = globalThis.setTimeout(() => { void refresh(); }, pollInterval);
      }
    };
    void refresh();
    return (): void => {
      active = false;
      if (timer !== false) { globalThis.clearTimeout(timer); }
    };
  }, [bridge]);
  return result;
};

export { useTeleteDashboard };
