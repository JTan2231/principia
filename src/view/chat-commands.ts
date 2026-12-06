import { useCallback, useState } from "react";
import type { SubmitEvent } from "react";
import type { ChatOptions } from "./use-chat-settings";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { SelectedChat } from "./use-workspace-navigation";

export type Confirmation =
  | { type: "logout" }
  | { type: "rename" | "delete"; chat: SelectedChat }
  | { type: "branch"; chat: SelectedChat; turnId: string; regenerate?: boolean }
  | { type: "revert"; chat: SelectedChat; turnId: string };

export function useChatConfirmation({ actions, navigation }: ChatWorkspace) {
  const { setDialogError } = actions;
  const { hideMenu } = navigation.menu;
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [dialogValue, setDialogValue] = useState("");

  function openConfirmation(next: Confirmation, value = "") {
    hideMenu();
    setDialogError(null);
    setDialogValue(value);
    setConfirmation(next);
  }

  const closeConfirmation = useCallback(() => {
    setDialogValue("");
    setDialogError(null);
    setConfirmation(null);
  }, [setDialogError]);


  return { confirmation, dialogValue, setDialogValue, openConfirmation, closeConfirmation };
}

export function chatCommands(workspace: ChatWorkspace, dialog: ReturnType<typeof useChatConfirmation>) {
  const { bridge, actions, connection, navigation, feeds, settings, delivery, conversation } = workspace;
  const { appState, ready, signingIn, getCurrentSelection, refresh, setApp } = connection;
  const { selected, selectChat, setArchived } = navigation;
  const { hideMenu } = navigation.menu;
  const { projectId, projects } = feeds;
  const { run, busy } = actions;
  const { generating, review } = conversation;
  const { confirmation, dialogValue, openConfirmation, closeConfirmation } = dialog;
  const { setDraft, setApprovalComment, sendMessage, setResponseError } = delivery;
  const { setOptions, modelOverride, pendingEffort, selectedModel, effortValue } = settings;

  function addProjectFolder() {
    void run(async () => {
      if (await bridge.addProjectFolder()) await projects.load();
    });
  }

  function submitConfirmation(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmation || busy) return;
    const choice = confirmation;
    const value = dialogValue.trim();
    if ((choice.type === "rename" || choice.type === "branch") && !value) return;

    void run(async () => {
      switch (choice.type) {
        case "logout":
          setApp(await bridge.logout());
          break;
        case "rename":
          await bridge.renameChat({ threadId: choice.chat.id, name: value });
          break;
        case "delete":
          await bridge.deleteChat({ threadId: choice.chat.id });
          if (getCurrentSelection() === choice.chat.id) selectChat(null);
          setDraft(choice.chat.id, "");
          setApprovalComment(choice.chat.id);
          review.clearComments(choice.chat.id);
          setOptions(choice.chat.id);
          setResponseError(choice.chat.id);
          break;
        case "revert":
          await bridge.revertChat({ threadId: choice.chat.id, beforeTurnId: choice.turnId });
          break;
        case "branch": {
          const branchModel = modelOverride || pendingEffort ? selectedModel : undefined;
          const branchOptions: ChatOptions = {
            model: branchModel?.model,
            effort: branchModel && effortValue !== "" ? effortValue : undefined,
            permissions: "read-only",
          };
          const result = await bridge.branchChat({ threadId: choice.chat.id, beforeTurnId: choice.turnId });
          setArchived(false);
          selectChat({ id: result.threadId, archived: false, projectId });
          setOptions(result.threadId, branchOptions);
          closeConfirmation();
          void sendMessage({ threadId: result.threadId, text: dialogValue, ...branchOptions }, result.threadId);
          refresh(result.threadId);
          return;
        }
        // No default
      }
      closeConfirmation();
      refresh(choice.type === "logout" ? undefined : choice.chat.id);
    }, true);
  }

  function toggleArchive() {
    if (!selected || !ready || busy || generating) return;
    const target = selected;
    hideMenu();
    void run(async () => {
      await (target.archived ? bridge.restoreChat({ threadId: target.id }) : bridge.archiveChat({ threadId: target.id }));
      if (getCurrentSelection() === target.id) {
        setArchived(!target.archived);
        selectChat({ ...target, archived: !target.archived });
      }
      refresh(target.id);
    });
  }

  function accountAction() {
    if (appState.connection === "offline") {
      void run(async () => {
        setApp(await bridge.reconnect());
        refresh();
      });
    } else if (ready && appState.account === "signedIn") {
      openConfirmation({ type: "logout" });
    } else if (ready) {
      void run(() => signingIn ? bridge.cancelLogin() : bridge.login());
    }
  }


  return { addProjectFolder, submitConfirmation, toggleArchive, accountAction };
}

export type ChatCommands = ReturnType<typeof chatCommands>;
export type ChatConfirmation = ReturnType<typeof useChatConfirmation>;
