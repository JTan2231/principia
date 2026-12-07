import React from "react";
import { TranscriptContent } from "./transcript-content";
import type { TranscriptProps } from "./chat-transcript-types";
import { hasText } from "#src/shared/text";
import { optionalAttribute } from "./optional-attribute";

const TranscriptRegion = ({ workspace, openConfirmation, labelId }: TranscriptProps & {
  readonly labelId?: string;
}): React.ReactNode => {
  const { transcript, updateFollowing, restorePosition } = workspace.viewport;
  const { busy } = workspace.feeds.chat;
  const settleImageLayout = React.useCallback(() => { restorePosition(busy); }, [restorePosition, busy]);
  return <section className="transcript" ref={transcript} aria-labelledby={labelId}
    aria-label={optionalAttribute(!hasText(labelId), "Chat messages")} tabIndex={optionalAttribute(hasText(labelId), 0)}
    onScroll={updateFollowing} onToggle={updateFollowing} onLoadCapture={settleImageLayout}>
    <TranscriptContent workspace={workspace} openConfirmation={openConfirmation} />
  </section>;
};

export { TranscriptRegion };
