import { DraftChatSidebar } from "./draft-chat-sidebar";
import type React from "react";
import type { SidebarResize } from "./sidebar-separator";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";
import { hasText } from "#src/shared/text";

const ChatTranscript = ({ workspace, openConfirmation, resize }: TranscriptProps & { readonly resize: SidebarResize; }): React.ReactNode => {
  const { hasSavedAshtray, isTranscript } = workspace.conversation;
  const { selectedId } = workspace.navigation;
  if (hasSavedAshtray && hasText(selectedId)) {
    return <DraftChatSidebar key={selectedId} workspace={workspace} openConfirmation={openConfirmation} sourceId={selectedId} resize={resize} />;
  }
  if (!isTranscript) { return false; }
  return <div className="chat-log"><TranscriptRegion workspace={workspace} openConfirmation={openConfirmation} /></div>;
};

export { ChatTranscript };
