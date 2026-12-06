import { useCallback, useEffect, useRef } from "react";

type Lifetime = Readonly<Pick<AbortSignal, "aborted">>;
type Load = (signal: Lifetime) => Promise<void>;

// A file switch, closed dialog, or explicit retry invalidates the previous result.
const useAsyncRequest = (enabled: boolean, load: Load): (() => void) => {
  const current = useRef(new AbortController());
  const start = useCallback(() => {
    current.current.abort();
    const controller = new AbortController();
    current.current = controller;
    queueMicrotask(() => {
      if (!controller.signal.aborted) { void load(controller.signal); }
    });
  }, [load]);
  useEffect(() => {
    if (enabled) { start(); }
    return (): void => { current.current.abort(); };
  }, [enabled, start]);
  return start;
};

export { type Lifetime, useAsyncRequest };
