import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";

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

const useGuidelines = (bridge: GuidelinesBridge) : GuidelinesResult => {
  const [value, setValue] = useState<string>();
  const [error, setError] = useState("");
  const lifetime = useRef(new AbortController());
  const load = useCallback(async (signal: Readonly<Pick<AbortSignal, "aborted">>): Promise<void> => {
    try {
      const saved = await bridge.getAshtrayGuidelines();
      if (!signal.aborted) {
        setValue(saved ?? "");
      }
    } catch (error_) {
      if (!signal.aborted) {
        setError(guidelinesError("load", error_));
      }
    }
  }, [bridge]);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void load(controller.signal);
      }
    });
    return (): void => { controller.abort(); };
  }, [load]);
  const retry = (): void => {
    setError("");
    void load(lifetime.current.signal);
  };
  return { error, retry, setError, setValue, value };
};

export { type GuidelinesBridge, guidelinesError, useGuidelines };
