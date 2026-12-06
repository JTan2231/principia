import { useCallback, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { Lifetime } from "./use-async-request";
import type { ModelCatalog } from "./model-settings";
import { useAsyncRequest } from "./use-async-request";

const useModelCatalog = (bridge: AppBridge, ready: boolean, signedIn: boolean): {
  readonly modelCatalog: ModelCatalog; readonly retryModels: () => void;
} => {
  const [modelCatalog, setModelCatalog] = useState<ModelCatalog>("loading");
  const load = useCallback(async (signal: Lifetime): Promise<void> => {
    if (!ready || !signedIn) { return; }
    setModelCatalog("loading");
    try {
      const models = await bridge.listModels();
      if (!signal.aborted) { setModelCatalog(models); }
    } catch {
      if (!signal.aborted) { setModelCatalog("failed"); }
    }
  }, [bridge, ready, signedIn]);
  const retryModels = useAsyncRequest(ready && signedIn, load);
  return { modelCatalog, retryModels };
};
export { useModelCatalog };
