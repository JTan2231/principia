import { ActivityRow } from "./conversation-activity";
import { Icon } from "./icon";
import { Markdown } from "./markdown";
import type { Message } from "./snapshots";
import type React from "react";
import type { TranscriptProps } from "./chat-transcript-types";
import { TurnMessageActions } from "./turn-message-actions";
import { labels } from "./labels";

const TranscriptMessage = ({ message, workspace, openConfirmation, editable, revertible, hasResponse, turnId }: TranscriptProps & {
  readonly message: Message; readonly editable: boolean; readonly revertible: boolean; readonly hasResponse: boolean; readonly turnId: string;
}): React.ReactNode => {
  const { openChatLink } = workspace.actions;
  if (message.kind === "activity") { return <ActivityRow message={message} />; }
  if (message.kind === "user") {
    const { selected } = workspace.navigation;
    const content = <div className="user-content">
      <div className="message-role">{labels.you}</div>
      <Markdown variant="user" text={message.text} openLink={openChatLink} lineBreaks />
      {selected && <TurnMessageActions editable={editable} revertible={revertible} hasResponse={hasResponse}
        selected={selected} turnId={turnId} text={message.text} openConfirmation={openConfirmation} />}
    </div>;
    return <div className="message message-user">{content}</div>;
  }
  const mark = <span className="assistant-mark"><Icon name="brand" size={17} /></span>;
  const reply = <div className="assistant-content">
    <div className="message-role">{labels.codex}</div>
    <Markdown variant="message" text={message.text} openLink={openChatLink} />
  </div>;
  return <div className="message message-assistant">{mark}{reply}</div>;
};
export { TranscriptMessage };
