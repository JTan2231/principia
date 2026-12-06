import { useCallback, useEffect, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteDryRun } from "#src/shared/telete-configuration";
import { messageFor } from "./feed";

interface DryRun {
  readonly path: string;
  readonly source: string;
  readonly run: DeepReadonly<TeleteDryRun>;
}
interface DryRunState {
  readonly current?: DryRun;
  readonly running: boolean;
  readonly cancelling: boolean;
  readonly cancelError: string;
  readonly start: (path: string, source: string) => void;
  readonly handleCancel: () => void;
}
const idWords = 4;

const useDryRun = (bridge: AppBridge, projectId: string): DryRunState => {
  const [current, setCurrent] = useState<DryRun>();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const running = current?.run.phase === "running";
  useEffect(() => bridge.subscribe(event => {
    if (event.type !== "teleteDryRunChanged") { return; }
    const { run } = event;
    setCurrent(previous => {
      if (previous?.run.id === run.id) { return { ...previous, run }; }
      return previous;
    });
  }), [bridge]);
  const start = (path: string, source: string): void => {
    if (running || cancelling) { return; }
    const runId = crypto.getRandomValues(new Uint32Array(idWords)).join("-");
    setCancelError("");
    setCurrent({ path, run: { id: runId, phase: "running", stages: [] }, source });
    const request = async (): Promise<void> => {
      try {
        await bridge.startTeleteDryRun({ path, projectId, runId, source });
      } catch (error) {
        const detail = messageFor(error);
        setCurrent(previous => {
          if (previous?.run.id === runId && previous.run.phase === "running") {
            return { path, run: { ...previous.run, error: detail, phase: "failed" }, source };
          }
          return previous;
        });
      }
    };
    void request();
  };
  const handleCancel = useCallback(() => {
    if (!running || cancelling) { return; }
    setCancelling(true);
    setCancelError("");
    const cancel = async (): Promise<void> => {
      try { await bridge.cancelTeleteDryRun({ runId: current.run.id }); }
      catch (error) { setCancelError(messageFor(error)); }
      setCancelling(false);
    };
    void cancel();
  }, [bridge, cancelling, current, running]);
  return { cancelError, cancelling, current, handleCancel, running, start };
};
export { type DryRun, type DryRunState, useDryRun };
