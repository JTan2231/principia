import { useCallback, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { Lifetime } from "./use-async-request";
import type { NewChatDefaults } from "./snapshots";
import { messageFor } from "./feed";
import { useAsyncRequest } from "./use-async-request";

interface DefaultsState {
  readonly defaultsError: string;
  readonly newChatDefaults?: NewChatDefaults;
  readonly retryDefaults: () => void;
  readonly saveDefaults: (defaults: NewChatDefaults) => void;
}
const useNewChatDefaults = (bridge: AppBridge): DefaultsState => {
  const [newChatDefaults, setNewChatDefaults] = useState<NewChatDefaults>();
  const [defaultsError, setDefaultsError] = useState("");
  const write = useRef(Symbol("defaults write"));
  const read = useCallback(async (signal: Lifetime): Promise<void> => {
    try {
      const defaults = await bridge.getNewChatDefaults();
      if (!signal.aborted) { setNewChatDefaults(defaults); setDefaultsError(""); }
    } catch (error) {
      if (!signal.aborted) { setDefaultsError(`Could not load new chat settings. ${messageFor(error)}`); }
    }
  }, [bridge]);
  const retryRead = useAsyncRequest(true, read);
  const saveDefaults = useCallback((defaults: NewChatDefaults) => {
    setNewChatDefaults(defaults);
    setDefaultsError("");
    const token = Symbol("defaults write");
    write.current = token;
    const save = async (): Promise<void> => {
      try { await bridge.setNewChatDefaults(defaults); }
      catch (error) { if (write.current === token) { setDefaultsError(`Could not save new chat settings. ${messageFor(error)}`); } }
    };
    void save();
  }, [bridge]);
  const retryDefaults = useCallback(() => {
    if (newChatDefaults) { saveDefaults(newChatDefaults); }
    else { retryRead(); }
  }, [newChatDefaults, retryRead, saveDefaults]);
  return { defaultsError, newChatDefaults, retryDefaults, saveDefaults };
};

export { useNewChatDefaults };
