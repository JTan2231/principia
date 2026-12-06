import { useCallback, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Lifetime } from "./use-async-request";
import type { TeleteConfigFile } from "#src/shared/telete-configuration";
import { messageFor } from "./feed";
import { useAsyncRequest } from "./use-async-request";

interface ConfigFiles {
  readonly files?: DeepReadonly<TeleteConfigFile[]>;
  readonly error: string;
  readonly path?: string;
  readonly handleRetryFiles: () => void;
  readonly setSelection: (selection: string) => void;
}
const useConfigFiles = (bridge: AppBridge, projectId: string, open: boolean): ConfigFiles => {
  const [files, setFiles] = useState<DeepReadonly<TeleteConfigFile[]>>();
  const [error, setError] = useState("");
  const [selection, setSelection] = useState("");
  const load = useCallback(async (signal: Lifetime): Promise<void> => {
    try {
      const result = await bridge.listTeleteConfigs({ projectId });
      if (!signal.aborted) {
        setFiles(result);
        setError("");
      }
    } catch (error_) {
      if (!signal.aborted) { setError(messageFor(error_)); }
    }
  }, [bridge, projectId]);
  const start = useAsyncRequest(open, load);
  const retry = useCallback(() => { setError(""); start(); }, [start]);
  const path = files?.find(file => file.path === selection)?.path ?? files?.at(0)?.path;
  return { error, files, handleRetryFiles: retry, path, setSelection };
};
export { type ConfigFiles, useConfigFiles };
