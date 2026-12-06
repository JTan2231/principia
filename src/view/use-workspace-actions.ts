import { useCallback, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import { messageFor } from "./feed";
import { settleRequest } from "./settle-request";

interface WorkspaceActionsResult {
  readonly actionError: string;
  readonly busy: boolean;
  readonly dialogError: string;
  readonly openChatLink: (url: string) => void;
  readonly run: (task: () => Promise<void>, inDialog?: boolean) => Promise<void>;
  readonly setActionError: React.Dispatch<React.SetStateAction<string>>;
  readonly setDialogError: React.Dispatch<React.SetStateAction<string>>;
}

interface GuidelinesDialogResult {
  readonly closeGuidelines: () => void;
  readonly editingGuidelines: boolean;
  readonly openGuidelines: () => void;
  readonly savingGuidelines: boolean;
  readonly setSavingGuidelines: React.Dispatch<React.SetStateAction<boolean>>;
}

const useWorkspaceActions = (bridge: AppBridge): WorkspaceActionsResult => {
  const [actionError, setActionError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [busy, setBusy] = useState(false);
  const actionInFlight = useRef(false);

  const run = async (task: () => Promise<void>, inDialog = false): Promise<void> => {
    if (actionInFlight.current) { return; }
    actionInFlight.current = true;
    setBusy(true);
    let setError = setActionError;
    if (inDialog) { setError = setDialogError; }
    setError("");
    await settleRequest(async () => {
      await task();
    }, (error) => {
      setError(messageFor(error));
    }, () => {
      actionInFlight.current = false;
      setBusy(false);
    });
  };

  const openChatLink = useCallback((url: string) => {
    const openLink = async (): Promise<void> => { try { await bridge.openChatLink({ url }); } catch (error) { setActionError(messageFor(error)); } };
    void openLink();
  }, [bridge]);

  return { actionError, busy, dialogError, openChatLink, run, setActionError, setDialogError };
};

const useGuidelinesDialog = (): GuidelinesDialogResult => {
  const [editingGuidelines, setEditingGuidelines] = useState(false);
  const [savingGuidelines, setSavingGuidelines] = useState(false);
  const closeGuidelines = useCallback(() => { setEditingGuidelines(false); }, []);
  const openGuidelines = useCallback(() => { setEditingGuidelines(true); }, []);
  return { closeGuidelines, editingGuidelines, openGuidelines, savingGuidelines, setSavingGuidelines };
};

export { useGuidelinesDialog, useWorkspaceActions };
