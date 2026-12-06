import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import React from "react";
import { composerMessage } from "./composer-message";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const placeholderFor = (online: boolean, ashtray: boolean): string => {
  if (!online) { return "Codex is offline"; }
  if (ashtray) { return "Describe the changes you want to draft"; }
  return "Message Codex";
};
const useComposerInput = (workspace: ChatWorkspace): {
  readonly draft: string;
  readonly submit: (event?: React.SubmitEvent<HTMLFormElement>) => void;
  readonly keyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  readonly change: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
} => {
  const { delivery, navigation, conversation, actions, viewport } = workspace;
  const draft = delivery.drafts[navigation.draftKey] ?? "";
  const change = React.useCallback((event: React.ChangeEvent<HTMLTextAreaElement>) => {
    delivery.setDraft(navigation.draftKey, event.currentTarget.value);
  }, [delivery, navigation.draftKey]);
  const submit = React.useCallback((event?: React.SubmitEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!draft.trim() || !conversation.canCompose || conversation.generating || actions.busy || conversation.unreachableChat) { return; }
    navigation.menu.hideMenu();
    viewport.follow();
    void delivery.sendMessage(composerMessage(workspace, draft), navigation.draftKey);
  }, [actions.busy, conversation, delivery, draft, navigation, viewport, workspace]);
  const keyDown = React.useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }, [submit]);
  return { change, draft, keyDown, submit };
};
const ComposerForm = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { conversation, viewport, feeds, connection, delivery, actions } = workspace;
  const { canCompose, isAshtray, generating, stopping, stopThreadId, unreachableChat } = conversation;
  const { change, draft, keyDown, submit } = useComposerInput(workspace);
  const stop = React.useCallback(() => {
    if (hasText(stopThreadId)) { void delivery.stopResponse(stopThreadId); }
  }, [delivery, stopThreadId]);
  const sendButton = <button type="submit" className="send-button" aria-label="Send message" title="Send message"
    disabled={!canCompose || actions.busy || generating || !draft.trim() || unreachableChat}>
    <Icon name="arrow-up" size={22} />
  </button>;
  const stopButton = <button type="button" className="send-button" aria-label="Stop response" title="Stop response"
    disabled={feeds.live?.phase === "stopping" || stopping} onClick={stop}><Icon name="stop" size={22} /></button>;
  return <form className="composer" onSubmit={submit}>
    <label className="visually-hidden" htmlFor="compose-message">{labels.messageCodex}</label>
    <textarea id="compose-message" ref={viewport.composer} rows={1} value={draft} onKeyDown={keyDown} onChange={change}
      placeholder={placeholderFor(connection.online, isAshtray)} disabled={!canCompose || (isAshtray && generating)} maxLength={65_536} />
    {hasText(stopThreadId) && stopButton}{!hasText(stopThreadId) && sendButton}
  </form>;
};
export { ComposerForm };
