import { ActivityRow } from "./conversation-activity";
import { CopyButton } from "./copy-button";
import { Icon } from "./icon";
import { Markdown } from "./markdown";
import type { Message } from "./snapshots";
import { MessageImages } from "./message-images";
import type React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TurnMessageActions } from "./turn-message-actions";
import { labels } from "./labels";

const TranscriptMessage = ({ message, workspace, openConfirmation, editable, revertible, hasResponse, turnId }: TranscriptProps & {
  readonly message: Message; readonly editable: boolean; readonly revertible: boolean; readonly hasResponse: boolean; readonly turnId: string;
}): React.ReactNode => {
  const { actions: { openChatLink }, bridge: { copyMessageText } } = workspace;
  if (message.kind === "activity") { return <ActivityRow message={message} copyMessageText={copyMessageText} />; }
  const canCopy = Boolean(message.text);
  const copy = canCopy && <CopyButton text={message.text} label={labels.copyMessage} copyMessageText={copyMessageText} />;
  if (message.kind === "user") {
    const { selected } = workspace.navigation;
    const turnActions = selected && openConfirmation && (editable || revertible) &&
      <TurnMessageActions editable={editable} revertible={revertible} hasResponse={hasResponse}
        selected={selected} turnId={turnId} text={message.text} images={message.images} openConfirmation={openConfirmation} />;
    return <div data-message-id={message.clientId ?? message.id} className="message message-user">
      <div className="user-content">
        <div className="message-role">{labels.you}</div>
        {message.text && <Markdown variant="user" text={message.text} openLink={openChatLink} lineBreaks />}
        <MessageImages images={message.images} />
        {(canCopy || Boolean(turnActions)) && <div className="message-actions">{copy}{turnActions}</div>}
      </div>
    </div>;
  }
  return <div data-message-id={message.clientId ?? message.id} className="message message-assistant">
    <span className="assistant-mark"><Icon name="brand" size={17} /></span>
    <div className="assistant-content">
      <div className="message-role">{labels.codex}</div>
      {message.text && <Markdown variant="message" text={message.text} openLink={openChatLink}
        threadId={workspace.navigation.selectedId ?? workspace.feeds.live?.threadId ?? workspace.feeds.activeChat?.id} />}
      <MessageImages images={message.images} />
      {canCopy && <div className="message-actions">{copy}</div>}
    </div>
  </div>;
};
export { TranscriptMessage };
