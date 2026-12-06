import type { KeyboardEvent, SubmitEvent } from "react";
import { Icon } from "./Icon";
import type { ChatWorkspace } from "./use-chat-workspace";

export function ChatComposer({ workspace, accountAction, statusText }: {
  workspace: ChatWorkspace;
  accountAction: () => void;
  statusText: string;
}) {
  const { navigation, connection, actions, conversation, settings, delivery, viewport, feeds } = workspace;
  const { draftKey, selected, composerProjectId } = navigation;
  const { hideMenu } = navigation.menu;
  const { online, ready, signedIn, signingIn } = connection;
  const { busy } = actions;
  const { canCompose, showComposer, isTranscript, isAshtray, generating, stopping, stopThreadId, unreachableChat } = conversation;
  const { newChatType, modelOverride, modelValue, selectedModel, effortValue, pendingEffort, permissionValue } = settings;
  const { drafts, setDraft, sendMessage, stopResponse } = delivery;
  const { following, jumpToLatest, follow, composer } = viewport;
  const { live } = feeds;
  const draft = drafts[draftKey] ?? "";
  const shouldSignIn = !canCompose && ready && !signedIn;

  function submitMessage(event?: SubmitEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = draft;
    if (!text.trim() || !canCompose || generating || busy || unreachableChat) return;
    const from = selected;
    const model = from ? modelOverride : modelValue;
    const effort = !from || selectedModel ? effortValue : pendingEffort;
    const messageOptions = {
      model: model === "" ? undefined : model,
      effort: effort === "" ? undefined : effort,
      permissions: permissionValue,
    };
    hideMenu();
    follow();
    void sendMessage({
      threadId: from?.id, text,
      ...(!from && newChatType === "ashtray" ? { type: newChatType } : {}),
      ...(!from && composerProjectId ? { projectId: composerProjectId } : {}),
      ...messageOptions,
    }, draftKey);
  }

  function composerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitMessage();
    }
  }

  if (!showComposer) return null;
  return <div className="composer-area">
    {!following && isTranscript && <button className="jump-button text-button" type="button"
      onClick={jumpToLatest}>Jump to latest</button>}

    {shouldSignIn
      ? <div className="composer-signin">
        <div><Icon name="account" /><output>
          {signingIn ? "Continue in your browser." : "Sign in to send messages."}
        </output></div>
        <button className={signingIn ? "secondary-button" : "primary-button"} type="button"
          onClick={accountAction} disabled={busy || generating}>{statusText}</button>
      </div>
      : <form className="composer" onSubmit={submitMessage}>
        <label className="visually-hidden" htmlFor="compose-message">Message Codex</label>
        <textarea id="compose-message" ref={composer} rows={1} value={draft} onKeyDown={composerKey}
          onChange={event => setDraft(draftKey, event.target.value)}
          placeholder={online ? (isAshtray ? "Describe the changes you want to draft" : "Message Codex") : "Codex is offline"}
          disabled={!canCompose || (isAshtray && generating)} maxLength={65_536} />
        {stopThreadId
          ? <button type="button" className="send-button" aria-label="Stop response" title="Stop response"
            disabled={live?.phase === "stopping" || stopping} onClick={() => { void stopResponse(stopThreadId); }}>
            <Icon name="stop" size={22} />
          </button>
          : <button type="submit" className="send-button" aria-label="Send message" title="Send message"
            disabled={!canCompose || busy || generating || !draft.trim() || unreachableChat}>
            <Icon name="arrow-up" size={22} />
          </button>}
      </form>}
  </div>;
}
