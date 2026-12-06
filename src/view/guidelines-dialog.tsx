import { AppDialog } from "./app-dialog";
import { AshtrayGuidelinesForm } from "./ashtray-guidelines-form";
import type { ChatWorkspace } from "./use-chat-workspace";
import React from "react";
import type { useGuidelinesDialog } from "./use-workspace-actions";

const GuidelinesDialog = ({ bridge, guidelines }: {
  readonly bridge: ChatWorkspace["bridge"];
  readonly guidelines: ReturnType<typeof useGuidelinesDialog>;
}): React.ReactNode => {
  const { editingGuidelines, savingGuidelines, setSavingGuidelines, closeGuidelines } = guidelines;
  if (!editingGuidelines) { return false; }
  return <AppDialog title="Ashtray guidelines" onCancel={closeGuidelines} busy={savingGuidelines}>
    <AshtrayGuidelinesForm bridge={bridge} busy={savingGuidelines} onBusyChange={setSavingGuidelines}
      onClose={closeGuidelines} />
  </AppDialog>;
};

export { GuidelinesDialog };
