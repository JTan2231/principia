import { hasText } from "#src/shared/text";
import { labels } from "./labels";
import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import type React from "react";

const ChatComposer = ({ workspace, accountAction, statusText }: {
  readonly workspace: ChatWorkspace;
  readonly accountAction: () => void;
  readonly statusText: string;
}) : React.ReactNode  => {
  const { navigation, connection, actions, conversation, settings, delivery, viewport, feeds } = workspace;
const { draftKey, selected, newProjectId } = navigation;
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

  const submitMessage = (event?: React.SubmitEvent<HTMLFormElement>) : void => {
    if (event) { event.preventDefault(); }
    const text = draft;
    if (!text.trim() || !canCompose || generating || busy || unreachableChat) {return;}
    const from = selected;
let model: string | undefined = modelValue;
if (from) { model = modelOverride; }
let effort = pendingEffort;
if (!from || selectedModel) { effort = effortValue; }
const messageOptions = {
      effort: effort === "" ? undefined : effort,
      model: model === "" ? undefined : model,
      permissions: permissionValue,
    };
    hideMenu();
    follow();
    void sendMessage({
      text, threadId: from?.id,
      ...(!from && newChatType === "ashtray" ? { type: newChatType } : {}),
      ...(!from && hasText(newProjectId) ? { projectId: newProjectId } : {}),
      ...messageOptions,
    }, draftKey);
  };

  const composerKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) : void => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitMessage();
    }
  };

  if (!showComposer) {return null;}
  return <div className="composer-area">
    {!following && isTranscript && <button className="jump-button text-button" type="button"
      onClick={jumpToLatest}>{labels.jumpToLatest}</button>}

    {shouldSignIn
      ? <div className="composer-signin">
        <div><Icon name="account" /><output>
          {signingIn ? "Continue in your browser." : "Sign in to send messages."}
        </output></div>
        <button className={signingIn ? "secondary-button" : "primary-button"} type="button"
          onClick={accountAction} disabled={busy || generating}>{statusText}</button>
      </div>
      : <form className="composer" onSubmit={submitMessage}>
        <label className="visually-hidden" htmlFor="compose-message">{labels.messageCodex}</label>
        <textarea id="compose-message" ref={composer} rows={1} value={draft} onKeyDown={composerKey}
          onChange={event =>{  setDraft(draftKey, event.target.value); }}
          placeholder={online ? (isAshtray ? "Describe the changes you want to draft" : "Message Codex") : "Codex is offline"}
          disabled={!canCompose || (isAshtray && generating)} maxLength={65_536} />
        {hasText(stopThreadId)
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
};

export { ChatComposer };
