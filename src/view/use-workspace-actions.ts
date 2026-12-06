import { useCallback, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import { messageFor } from "./feed";

interface WorkspaceActionsResult {
  readonly actionError: string | null;
  readonly busy: boolean;
  readonly dialogError: string | null;
  readonly openChatLink: (url: string) => void;
  readonly run: (task: () => Promise<void>, inDialog?: boolean) => Promise<void>;
  readonly setActionError: React.Dispatch<React.SetStateAction<string | null>>;
  readonly setDialogError: React.Dispatch<React.SetStateAction<string | null>>;
}

interface GuidelinesDialogResult {
  readonly closeGuidelines: () => void;
  readonly editingGuidelines: boolean;
  readonly openGuidelines: () => void;
  readonly savingGuidelines: boolean;
  readonly setSavingGuidelines: React.Dispatch<React.SetStateAction<boolean>>;
}

const useWorkspaceActions = (bridge: AppBridge)  : WorkspaceActionsResult => {
  const [actionError, setActionError] = useState<string | null>(null);
const [dialogError, setDialogError] = useState<string | null>(null);
const [busy, setBusy] = useState(false);
const actionInFlight = useRef(false);

  const run = async (task: () => Promise<void>, inDialog = false) : Promise<void> => {
    if (actionInFlight.current) {return;}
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
  };

  const openChatLink = useCallback((url: string) => {
    void bridge.openChatLink({ url }).catch((error: unknown) =>{  setActionError(messageFor(error)); });
  }, [bridge]);

  return { actionError, busy, dialogError, openChatLink, run, setActionError, setDialogError };
};

const useGuidelinesDialog = ()  : GuidelinesDialogResult => {
  const [editingGuidelines, setEditingGuidelines] = useState(false);
const [savingGuidelines, setSavingGuidelines] = useState(false);
const closeGuidelines = useCallback(() =>{  setEditingGuidelines(false); }, []);
const openGuidelines = useCallback(() =>{  setEditingGuidelines(true); }, []);
  return { closeGuidelines, editingGuidelines, openGuidelines, savingGuidelines, setSavingGuidelines };
};

export { useGuidelinesDialog, useWorkspaceActions };
