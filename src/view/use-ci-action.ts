import type { ManagedCiAction, ManagedCiSummary } from "#src/shared/managed-ci";
import { useCallback, useState } from "react";
import type { CiActionHandler } from "./ci-run-status";
import type { DeepReadonly } from "#src/shared/readonly";

interface ActionState {
  readonly pending: ManagedCiAction | "";
  readonly confirmation: ManagedCiAction | "";
  readonly revision: string;
  readonly error: string;
  readonly valid: boolean;
  readonly setRevision: (revision: string) => void;
  readonly request: (action: ManagedCiAction) => void;
  readonly onConfirm: () => void;
  readonly onBack: () => void;
}

const validCommit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;

const applyAction = async (act: CiActionHandler, run: DeepReadonly<ManagedCiSummary>, { action, revision }: { readonly action: ManagedCiAction; readonly revision: string; }): Promise<void> => {
  if (action === "repair") {
    await act(run, action, revision.trim());
    return;
  }
  await act(run, action);
};

const actionError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Could not apply the CI action.";
};

const useCiAction = (run: DeepReadonly<ManagedCiSummary>, act: CiActionHandler): ActionState => {
  const [pending, setPending] = useState<ManagedCiAction | "">("");
  const [confirmation, setConfirmation] = useState<ManagedCiAction | "">("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState("");
  const apply = useCallback(async (action: ManagedCiAction): Promise<void> => {
    setPending(action);
    setError("");
    try {
      await applyAction(act, run, { action, revision });
      setConfirmation("");
      setRevision("");
    } catch (error_) {
      setError(actionError(error_));
    }
    setPending("");
  }, [act, revision, run]);
  const request = (action: ManagedCiAction): void => {
    if (action === "refresh") {
      void apply(action);
    } else {
      setConfirmation(action);
    }
  };
  const onConfirm = (): void => {
    if (confirmation) {
      void apply(confirmation);
    }
  };
  const onBack = (): void => { setConfirmation(""); };
  const valid = Boolean(confirmation && run.actions.includes(confirmation) &&
    (confirmation !== "repair" || validCommit.test(revision.trim())));
  return { confirmation, error, onBack, onConfirm, pending, request, revision, setRevision, valid };
};

export { useCiAction };
