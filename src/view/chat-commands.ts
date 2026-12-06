import { useCallback, useState } from "react";
import type { ChatImage } from "#src/shared/rpc";
import type { ChatOptions } from "./model-settings";
import type { ChatSummary } from "./snapshots";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { SelectedChat } from "./use-navigation";
import type { SubmitEvent } from "react";
import { emptyDraft } from "./message-draft";
import { hasText } from "#src/shared/text";

interface ChatConfirmationResult {
  readonly closeConfirmation: () => void;
  readonly confirmation?: Confirmation;
  readonly dialogValue: string;
  readonly openConfirmation: (next: Confirmation, value?: string) => void;
  readonly setDialogValue: React.Dispatch<React.SetStateAction<string>>;
}

interface ChatCommandsResult {
  readonly accountAction: () => void;
  readonly addProjectFolder: () => void;
  readonly confirmDeleteChat: (chat: ChatSummary) => void;
  readonly submitConfirmation: (event: SubmitEvent<HTMLFormElement>) => void;
}

type Confirmation =
  | { readonly type: "logout"; }
  | { readonly type: "rename"; readonly chat: SelectedChat; }
  | { readonly type: "delete"; readonly chat: ChatSummary; }
  | { readonly type: "branch"; readonly chat: SelectedChat; readonly turnId: string; readonly regenerate?: boolean; readonly images?: readonly ChatImage[]; }
  | { readonly type: "revert"; readonly chat: SelectedChat; readonly turnId: string; };

const useChatConfirmation = ({ actions, navigation }: ChatWorkspace): ChatConfirmationResult => {
  const { setDialogError } = actions;
  const { hideMenu } = navigation.menu;
  const [dialog, setDialog] = useState<{ readonly confirmation?: Confirmation; }>({});
  const [dialogValue, setDialogValue] = useState("");

  const openConfirmation = (next: Confirmation, value = ""): void => {
    hideMenu();
    setDialogError("");
    setDialogValue(value);
    setDialog({ confirmation: next });
  };

  const closeConfirmation = useCallback(() => {
    setDialogValue("");
    setDialogError("");
    setDialog({});
  }, [setDialogError]);

  return { ...dialog, closeConfirmation, dialogValue, openConfirmation, setDialogValue };
};

const branchOptions = (settings: ChatWorkspace["settings"]): ChatOptions => {
  const { modelOverride, pendingEffort, selectedModel, effortValue } = settings;
  if ((!hasText(modelOverride) && !hasText(pendingEffort)) || !selectedModel) { return { permissions: "read-only" }; }
  if (effortValue !== "") { return { effort: effortValue, model: selectedModel.model, permissions: "read-only" }; }
  return { model: selectedModel.model, permissions: "read-only" };
};

const deleteChat = async (workspace: ChatWorkspace, id: string): Promise<void> => {
  await workspace.bridge.deleteChat({ threadId: id });
  workspace.feeds.removeFromHistory(id);
  workspace.navigation.closeChat(id);
  workspace.delivery.setDraft(id, emptyDraft);
  workspace.delivery.setApprovalComment(id);
  workspace.conversation.review.clearComments(id);
  workspace.settings.setOptions(id);
  workspace.delivery.setResponseError(id);
};

const branchChat = async (workspace: ChatWorkspace, choice: Extract<Confirmation, { readonly type: "branch"; }>, dialog: ChatConfirmationResult): Promise<void> => {
  const options = branchOptions(workspace.settings);
  const { threadId } = await workspace.bridge.branchChat({ beforeTurnId: choice.turnId, threadId: choice.chat.id });
  workspace.navigation.openChat({ id: threadId, projectId: workspace.feeds.projectId });
  workspace.settings.setOptions(threadId, options);
  dialog.closeConfirmation();
  void workspace.delivery.sendMessage({ ...options, images: choice.images, text: dialog.dialogValue, threadId }, threadId);
  workspace.connection.refresh(threadId);
};

const changeChat = async (workspace: ChatWorkspace, choice: Exclude<Confirmation, { readonly type: "logout" | "branch"; }>, name: string): Promise<void> => {
  const threadId = choice.chat.id;
  if (choice.type === "rename") { await workspace.bridge.renameChat({ name, threadId }); }
  else if (choice.type === "delete") { await deleteChat(workspace, threadId); }
  else if ("turnId" in choice) { await workspace.bridge.revertChat({ beforeTurnId: choice.turnId, threadId }); }
};
const confirm = async (workspace: ChatWorkspace, choice: Confirmation, dialog: ChatConfirmationResult): Promise<void> => {
  if (choice.type === "branch") {
    await branchChat(workspace, choice, dialog);
  } else if (choice.type === "logout") {
    workspace.connection.setApp(await workspace.bridge.logout());
    dialog.closeConfirmation();
    workspace.connection.refresh();
  } else {
    await changeChat(workspace, choice, dialog.dialogValue.trim());
    dialog.closeConfirmation();
    workspace.connection.refresh(choice.chat.id);
  }
};
const accountCommand = (workspace: ChatWorkspace, dialog: ChatConfirmationResult): void => {
  const { bridge, actions, connection } = workspace;
  const { appState, ready, signingIn, setApp, refresh } = connection;
  if (appState.connection === "offline") {
    void actions.run(async () => {
      setApp(await bridge.reconnect());
      refresh();
    });
  } else if (ready && appState.account === "signedIn") {
    dialog.openConfirmation({ type: "logout" });
  } else if (ready && signingIn) { void actions.run(async () => bridge.cancelLogin()); }
  else if (ready) { void actions.run(async () => bridge.login()); }
};

const chatCommands = (workspace: ChatWorkspace, dialog: ChatConfirmationResult): ChatCommandsResult => {
  const submitConfirmation = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const choice = dialog.confirmation;
    if (!choice || workspace.actions.busy) { return; }
    if ((choice.type === "rename" || (choice.type === "branch" && (choice.images?.length ?? 0) === 0)) && !dialog.dialogValue.trim()) { return; }
    void workspace.actions.run(async () => confirm(workspace, choice, dialog), true);
  };
  const addProjectFolder = (): void => {
    void workspace.actions.run(async () => {
      if (await workspace.bridge.addProjectFolder()) { await workspace.feeds.projects.load(); }
    });
  };
  const confirmDeleteChat = (chat: ChatSummary): void => {
    dialog.openConfirmation({ chat, type: "delete" });
  };
  return { accountAction: (): void => { accountCommand(workspace, dialog); }, addProjectFolder, confirmDeleteChat, submitConfirmation };
};

type ChatConfirmation = ReturnType<typeof useChatConfirmation>;

export { chatCommands, type ChatConfirmation, type Confirmation, useChatConfirmation };
