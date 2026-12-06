import { useCallback, useRef, useState } from "react";
import type { AppBridge } from "../shared/rpc";
import { messageFor } from "./feed";

export function useWorkspaceActions(bridge: AppBridge) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const actionInFlight = useRef(false);

  async function run(task: () => Promise<void>, inDialog = false) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    (inDialog ? setDialogError : setActionError)(null);
    try {
      await task();
    } catch (error) {
      (inDialog ? setDialogError : setActionError)(messageFor(error));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  const openChatLink = useCallback((url: string) => {
    void bridge.openChatLink({ url }).catch((error: unknown) => setActionError(messageFor(error)));
  }, [bridge]);

  return { actionError, setActionError, dialogError, setDialogError, busy, run, openChatLink };
}

export function useGuidelinesDialog() {
  const [editingGuidelines, setEditingGuidelines] = useState(false);
  const [savingGuidelines, setSavingGuidelines] = useState(false);
  const closeGuidelines = useCallback(() => setEditingGuidelines(false), []);

  const openGuidelines = useCallback(() => setEditingGuidelines(true), []);
  return { editingGuidelines, savingGuidelines, setSavingGuidelines, openGuidelines, closeGuidelines };
}
