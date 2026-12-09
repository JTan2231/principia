import type { ChatImage, ChatStartingSettings } from "#src/shared/rpc";
import { confirmDeletion, previewDeletion } from "./chat-deletion";
import { useCallback, useState } from "react";
import type { ChatOptions } from "./model-settings";
import type { ChatSummary } from "./snapshots";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { DeleteConfirmation } from "./chat-deletion";
import type { SelectedChat } from "./use-navigation";
import type { SubmitEvent } from "react";
import { hasText } from "#src/shared/text";

interface ChatConfirmationResult {
  readonly closeConfirmation: () => void;
  readonly confirmation?: Confirmation;
  readonly dialogValue: string;
  readonly openConfirmation: (next: Confirmation, value?: string) => void;
  readonly replaceConfirmation: (next: Confirmation) => void;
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
  | DeleteConfirmation
  | { readonly type: "branch"; readonly chat: SelectedChat; readonly turnId: string; readonly regenerate?: boolean; readonly images?: readonly ChatImage[]; }
  | { readonly type: "revert"; readonly chat: SelectedChat; readonly turnId: string; };

const useChatConfirmation = (workspace: ChatWorkspace): ChatConfirmationResult => {
  const { actions, navigation } = workspace;
  const { setDialogError } = actions;
  const { hideMenu } = navigation.menu;
  const [dialog, setDialog] = useState<{ readonly confirmation?: Confirmation; }>({});
  const [dialogValue, setDialogValue] = useState("");

  const replaceConfirmation = (confirmation: Confirmation): void => { setDialog({ confirmation }); };

  const openConfirmation = (next: Confirmation, value = ""): void => {
    hideMenu();
    setDialogError("");
    setDialogValue(value);
    if (next.type === "delete") {
      void actions.run(async () => {
        replaceConfirmation(next);
        await previewDeletion(workspace, next, { replaceConfirmation });
      }, true);
      return;
    }
    replaceConfirmation(next);
  };

  const closeConfirmation = useCallback(() => {
    setDialogValue("");
    setDialogError("");
    setDialog({});
  }, [setDialogError]);

  return { ...dialog, closeConfirmation, dialogValue, openConfirmation, replaceConfirmation, setDialogValue };
};

const branchOptions = (settings: ChatWorkspace["settings"], starting?: Readonly<ChatStartingSettings>): ChatOptions => {
  if (starting) {
    return { model: starting.model, permissions: "read-only", speed: starting.speed, ...(hasText(starting.effort) && { effort: starting.effort }) };
  }
  const { modelOverride, pendingEffort, selectedModel, effortValue, speedOverride } = settings;
  const options: ChatOptions = { permissions: "read-only", speed: speedOverride };
  if ((!hasText(modelOverride) && !hasText(pendingEffort)) || !selectedModel) { return options; }
  if (effortValue !== "") { return { ...options, effort: effortValue, model: selectedModel.model }; }
  return { ...options, model: selectedModel.model };
};

const branchChat = async (workspace: ChatWorkspace, choice: Extract<Confirmation, { readonly type: "branch"; }>, dialog: ChatConfirmationResult): Promise<void> => {
  const { threadId, settings } = await workspace.bridge.branchChat({
    beforeTurnId: choice.turnId, edit: choice.regenerate !== true, threadId: choice.chat.id,
  });
  const options = branchOptions(workspace.settings, settings);
  workspace.navigation.openChat({ id: threadId, projectId: workspace.feeds.projectId });
  workspace.settings.setOptions(threadId, options);
  dialog.closeConfirmation();
  void workspace.delivery.sendMessage({ ...options, images: choice.images, text: dialog.dialogValue, threadId }, threadId);
  workspace.connection.refresh(threadId);
};

const changeChat = async (workspace: ChatWorkspace, choice: Extract<Confirmation, { readonly type: "rename" | "revert"; }>, name: string): Promise<void> => {
  const threadId = choice.chat.id;
  if (choice.type === "rename") { return workspace.bridge.renameChat({ name, threadId }); }
  return workspace.bridge.revertChat({ beforeTurnId: choice.turnId, threadId });
};
const confirm = async (workspace: ChatWorkspace, choice: Confirmation, dialog: ChatConfirmationResult): Promise<void> => {
  if (choice.type === "branch") {
    await branchChat(workspace, choice, dialog);
  } else if (choice.type === "delete") {
    await confirmDeletion(workspace, choice, dialog);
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
      const folder = await workspace.bridge.addProjectFolder();
      if (folder) {
        workspace.navigation.setComposerProject(folder.id, workspace.navigation.activeTabId);
        await workspace.feeds.projects.load();
      }
    });
  };
  const confirmDeleteChat = (chat: ChatSummary): void => {
    dialog.openConfirmation({ chat, type: "delete" });
  };
  return { accountAction: (): void => { accountCommand(workspace, dialog); }, addProjectFolder, confirmDeleteChat, submitConfirmation };
};

type ChatConfirmation = ReturnType<typeof useChatConfirmation>;

export { chatCommands, type ChatConfirmation, type Confirmation, useChatConfirmation };
