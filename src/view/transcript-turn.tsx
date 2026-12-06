import { ActivityRow } from "./conversation-activity";
import type { ChatTurn } from "./snapshots";
import { Icon } from "./icon";
import { Markdown } from "./markdown";
import type React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { labels } from "./labels";

const TranscriptTurn = ({ turn, workspace, openConfirmation }: TranscriptProps & { readonly turn: ChatTurn }) : React.ReactNode  => {
  const { isAshtray, generating, canCompose } = workspace.conversation;
const { selected } = workspace.navigation;
const { activeChat } = workspace.feeds;
const { ready } = workspace.connection;
const { busy, openChatLink } = workspace.actions;
const savedChat = Boolean(activeChat);
const canChangeTurn = !isAshtray && selected !== null && savedChat && !selected.archived && ready &&
    !generating && !busy && turn.status !== "inProgress" && turn.id !== "starting";
const revertible = canChangeTurn && activeChat?.historyMode === "paginated";
const editable = canChangeTurn && canCompose;
const hasResponse = turn.messages.some(message => message.kind === "assistant");
  return <article className="turn" aria-label="Conversation turn">
    {turn.messages.map(message => message.kind === "activity"
      ? <ActivityRow key={message.id} message={message} />
      : (message.kind === "user" ? <div key={message.id} className="message message-user">
        <div className="user-content">
          <div className="message-role">{labels.you}</div>
          <Markdown className="message-text user-bubble" text={message.text} openLink={openChatLink} lineBreaks />
          {(editable || revertible) && <div className="message-actions">
            {editable && <button type="button" className="icon-button" aria-label="Edit message in a new chat"
              title="Edit message in a new chat"
              onClick={() =>{  openConfirmation({ type: "branch", chat: selected, turnId: turn.id }, message.text); }}>
              <Icon name="branch" size={16} />
            </button>}
            {editable && hasResponse && <button type="button" className="icon-button"
              aria-label="Regenerate reply in a new chat" title="Regenerate reply in a new chat"
              onClick={() =>{  openConfirmation({
                type: "branch", chat: selected, turnId: turn.id, regenerate: true,
              }, message.text); }}>
              <Icon name="regenerate" size={16} />
            </button>}
            {revertible && <button type="button" className="icon-button" aria-label="Remove this turn and later turns"
              title="Remove this turn and later turns" onClick={() =>{  openConfirmation({
                type: "revert", chat: selected, turnId: turn.id,
              }); }}>
              <Icon name="revert" size={16} />
            </button>}
          </div>}
        </div>
      </div>
      : <div key={message.id} className="message message-assistant">
        <span className="assistant-mark"><Icon name="brand" size={17} /></span>
        <div className="assistant-content">
          <div className="message-role">{labels.codex}</div>
          <Markdown className="message-text" text={message.text} openLink={openChatLink} />
        </div>
      </div>))}
    {turn.status === "interrupted" && <p className="turn-state">{labels.responseStopped}</p>}
    {turn.status === "failed" && <p className="turn-state">{labels.responseIncomplete}</p>}
  </article>;
};

export { TranscriptTurn };
