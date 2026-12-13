import type { ChatWorkspace } from "./use-chat-workspace";
import type { MessageDraft } from "./message-draft";
import React from "react";
import { composerMessage } from "./composer-message";
import { useComposerPosition } from "./use-composer-position";

const useComposerInput = (workspace: ChatWorkspace, draft: MessageDraft, canSend: boolean): {
  readonly submit: (event?: React.SubmitEvent<HTMLFormElement>) => void;
  readonly keyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  readonly change: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
} => {
  const { delivery, navigation, conversation, actions, viewport } = workspace;
  useComposerPosition(workspace, draft.text);
  const change = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = event.currentTarget.value;
    delivery.setDraft(navigation.draftKey, previous => ({ ...previous, text }));
  }, [delivery, navigation.draftKey]);
  const submit = React.useCallback((event?: React.SubmitEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!canSend || !conversation.canCompose || conversation.generating || actions.busy || conversation.unreachableChat) { return; }
    navigation.menu.hideMenu();
    viewport.follow();
    void delivery.sendMessage(composerMessage(workspace, draft), navigation.draftKey);
  }, [actions.busy, canSend, conversation, delivery, draft, navigation, viewport, workspace]);
  const keyDown = React.useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }, [submit]);
  return { change, keyDown, submit };
};
export { useComposerInput };
