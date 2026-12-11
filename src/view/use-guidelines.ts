import { useCallback, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { Lifetime } from "./use-async-request";
import { useAsyncRequest } from "./use-async-request";

interface GuidelinesResult {
  readonly error: string;
  readonly retry: () => void;
  readonly setError: React.Dispatch<React.SetStateAction<string>>;
  readonly setValue: React.Dispatch<React.SetStateAction<string | undefined>>;
  readonly value: string | undefined;
}

type GuidelinesBridge = Readonly<Pick<AppBridge, "getAshtrayGuidelines" | "setAshtrayGuidelines">>;

const guidelinesError = (action: "load" | "save", error: unknown): string => {
  const message = `Could not ${action} Ashtray guidelines.`;
  if (error instanceof Error && error.message !== "") {
    return `${message} ${error.message}`;
  }
  return message;
};

const useGuidelines = (bridge: GuidelinesBridge, projectId: string): GuidelinesResult => {
  const [value, setValue] = useState<string>();
  const [error, setError] = useState("");
  const load = useCallback(async (signal: Lifetime): Promise<void> => {
    try {
      const saved = await bridge.getAshtrayGuidelines({ projectId });
      if (!signal.aborted) {
        setValue(saved ?? "");
      }
    } catch (error_) {
      if (!signal.aborted) {
        setError(guidelinesError("load", error_));
      }
    }
  }, [bridge, projectId]);
  const start = useAsyncRequest(true, load);
  const retry = useCallback(() => { setError(""); start(); }, [start]);
  return { error, retry, setError, setValue, value };
};

export { type GuidelinesBridge, guidelinesError, useGuidelines };
