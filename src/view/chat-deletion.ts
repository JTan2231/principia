import type { ChatDeletionFork, ChatDeletionPreview, ChatDeletionResult } from "#src/shared/rpc";
import type { ChatConfirmation } from "./chat-commands";
import type { ChatSummary } from "./snapshots";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { DeepReadonly } from "#src/shared/readonly";
import { labels } from "./labels";

interface DeleteConfirmation {
  readonly type: "delete";
  readonly chat: ChatSummary;
  readonly preview?: DeepReadonly<ChatDeletionPreview>;
  readonly deletedForks?: readonly Readonly<ChatDeletionFork>[];
}

type DeletionDialog = Pick<ChatConfirmation, "closeConfirmation" | "replaceConfirmation">;

const previewDeletion = async (workspace: ChatWorkspace, choice: DeleteConfirmation, dialog: Pick<DeletionDialog, "replaceConfirmation">): Promise<void> => {
  const preview = await workspace.bridge.previewChatDeletion({ threadId: choice.chat.id });
  dialog.replaceConfirmation({ ...choice, preview });
};

const showDeletionResult = (workspace: ChatWorkspace, dialog: DeletionDialog, { choice, result }: {
  readonly choice: DeleteConfirmation;
  readonly result: DeepReadonly<ChatDeletionResult>;
}): void => {
  for (const id of result.deletedIds) {
    workspace.removeDeletedChat(id);
  }
  if (result.deletedIds.length > 0) {
    workspace.connection.refresh(choice.chat.id);
  }
  if (result.deletedIds.includes(choice.chat.id)) {
    dialog.closeConfirmation();
    return;
  }
  const deletedForks = choice.preview?.forks.filter(fork => result.deletedIds.includes(fork.id)) ?? [];
  dialog.replaceConfirmation({ ...choice, deletedForks: [...(choice.deletedForks ?? []), ...deletedForks], preview: result.preview });
  workspace.actions.setDialogError(result.error ?? labels.deleteScopeChanged);
};

const confirmDeletion = async (workspace: ChatWorkspace, choice: DeleteConfirmation, dialog: DeletionDialog): Promise<void> => {
  const { preview, ...awaitingPreview } = choice;
  if (!preview) {
    return previewDeletion(workspace, choice, dialog);
  }
  const threadId = choice.chat.id;
  const result = await workspace.bridge.deleteChat({ forkIds: preview.forks.map(fork => fork.id), threadId }).catch((error: unknown) => {
    dialog.replaceConfirmation(awaitingPreview);
    throw error;
  });
  showDeletionResult(workspace, dialog, { choice, result });
};

export { confirmDeletion, type DeleteConfirmation, previewDeletion };
