import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import React from "react";
import { hasText } from "#src/shared/text";

const ComposerSendButton = ({ workspace, canSend }: { readonly workspace: ChatWorkspace; readonly canSend: boolean }): React.ReactNode => {
  const { conversation: { stopThreadId, stopping, canCompose, generating, unreachableChat }, delivery, feeds, actions } = workspace;
  const stop = React.useCallback(() => {
    if (hasText(stopThreadId)) { void delivery.stopResponse(stopThreadId); }
  }, [delivery, stopThreadId]);
  const sendButton = <button type="submit" className="send-button" aria-label="Send message" title="Send message"
    disabled={!canCompose || actions.busy || generating || !canSend || unreachableChat}>
    <Icon name="arrow-up" size={22} />
  </button>;
  const stopButton = <button type="button" className="send-button" aria-label="Stop response" title="Stop response"
    disabled={feeds.live?.phase === "stopping" || stopping} onClick={stop}><Icon name="stop" size={22} /></button>;
  if (hasText(stopThreadId)) { return stopButton; }
  return sendButton;
};
export { ComposerSendButton };
