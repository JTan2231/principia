import { hasText } from "#src/shared/text";
import { type SubmitEvent, useCallback, useState } from "react";
import type { ChatOptions } from "./use-chat-settings";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { SelectedChat } from "./use-workspace-navigation";

interface ChatConfirmationResult {
  readonly closeConfirmation: () => void;
  readonly confirmation: Confirmation | null;
  readonly dialogValue: string;
  readonly openConfirmation: (next: Confirmation, value?: string) => void;
  readonly setDialogValue: React.Dispatch<React.SetStateAction<string>>;
}

interface ChatCommandsResult {
  readonly accountAction: () => void;
  readonly addProjectFolder: () => void;
  readonly submitConfirmation: (event: SubmitEvent<HTMLFormElement>) => void;
  readonly toggleArchive: () => void;
}

type Confirmation =
  | { readonly type: "logout" }
  | { readonly type: "rename" | "delete"; readonly chat: SelectedChat }
  | { readonly type: "branch"; readonly chat: SelectedChat; readonly turnId: string; readonly regenerate?: boolean }
  | { readonly type: "revert"; readonly chat: SelectedChat; readonly turnId: string };

const useChatConfirmation = ({ actions, navigation }: ChatWorkspace)  : ChatConfirmationResult => {
  const { setDialogError } = actions;
const { hideMenu } = navigation.menu;
const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
const [dialogValue, setDialogValue] = useState("");

  const openConfirmation = (next: Confirmation, value = "") : void => {
    hideMenu();
    setDialogError(null);
    setDialogValue(value);
    setConfirmation(next);
  };

  const closeConfirmation = useCallback(() => {
    setDialogValue("");
    setDialogError(null);
    setConfirmation(null);
  }, [setDialogError]);


  return { closeConfirmation, confirmation, dialogValue, openConfirmation, setDialogValue };
};

const chatCommands = (workspace: ChatWorkspace, dialog: ReturnType<typeof useChatConfirmation>)  : ChatCommandsResult => {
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

  const addProjectFolder = () : void => {
    void run(async () => {
      if (await bridge.addProjectFolder()) {await projects.load();}
    });
  };

  const submitConfirmation = (event: SubmitEvent<HTMLFormElement>) : void => {
    event.preventDefault();
    if (!confirmation || busy) {return;}
    const choice = confirmation;
const value = dialogValue.trim();
    if ((choice.type === "rename" || choice.type === "branch") && !value) {return;}

    void run(async () => {
      switch (choice.type) {
        case "logout": {
          setApp(await bridge.logout());
          break;
        }
        case "rename": {
          await bridge.renameChat({ threadId: choice.chat.id, name: value });
          break;
        }
        case "delete": {
          await bridge.deleteChat({ threadId: choice.chat.id });
          if (getCurrentSelection() === choice.chat.id) selectChat(null);
          setDraft(choice.chat.id, "");
          setApprovalComment(choice.chat.id);
          review.clearComments(choice.chat.id);
          setOptions(choice.chat.id);
          setResponseError(choice.chat.id);
          break;
        }
        case "revert": {
          await bridge.revertChat({ threadId: choice.chat.id, beforeTurnId: choice.turnId });
          break;
        }
        case "branch": {
          const branchModel = hasText(modelOverride) || hasText(pendingEffort) ? selectedModel : undefined;
const branchOptions: ChatOptions = {
            effort: branchModel && effortValue !== "" ? effortValue : undefined,
            model: branchModel?.model,
            permissions: "read-only",
          };
const result = await bridge.branchChat({ beforeTurnId: choice.turnId, threadId: choice.chat.id });
          setArchived(false);
          selectChat({ archived: false, id: result.threadId, projectId });
          setOptions(result.threadId, branchOptions);
          closeConfirmation();
          void sendMessage({ text: dialogValue, threadId: result.threadId, ...branchOptions }, result.threadId);
          refresh(result.threadId);
          return;
        }
        // No default
      }
      closeConfirmation();
      refresh(choice.type === "logout" ? undefined : choice.chat.id);
    }, true);
  };

  const toggleArchive = () : void => {
    if (!selected || !ready || busy || generating) {return;}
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
  };

  const accountAction = () : void => {
    if (appState.connection === "offline") {
      void run(async () => {
        setApp(await bridge.reconnect());
        refresh();
      });
    } else if (ready && appState.account === "signedIn") {
      openConfirmation({ type: "logout" });
    } else if (ready) {
      void run( signingIn ? bridge.cancelLogin : bridge.login);
    }
  };


  return { accountAction, addProjectFolder, submitConfirmation, toggleArchive };
};

type ChatCommands = ReturnType<typeof chatCommands>;
type ChatConfirmation = ReturnType<typeof useChatConfirmation>;

export { chatCommands, useChatConfirmation, type ChatCommands, type ChatConfirmation, type Confirmation };
