import { Activity } from "react";
import { DraftChatSidebar } from "./draft-chat-sidebar";
import type React from "react";
import type { SidebarResize } from "./sidebar-separator";
import type { TranscriptProps } from "./chat-transcript-types";
import { TranscriptRegion } from "./transcript-region";
import type { WorkspaceTab } from "./workspace-tabs";

type ChatTranscriptProps = TranscriptProps & { readonly resize: SidebarResize; };

const draftSidebar = (tab: WorkspaceTab, props: ChatTranscriptProps): React.JSX.Element | false => {
  if (tab.view.kind !== "chat") { return false; }
  const { workspace } = props;
  let page: { readonly mode: "visible" | "hidden"; readonly source?: ChatTranscriptProps } = { mode: "hidden" };
  if (tab.id === workspace.navigation.activeTabId && workspace.conversation.hasSavedAshtray) {
    page = { mode: "visible", source: props };
  }
  // Activity preserves discussion input and detaches its subscriptions while the record is hidden.
  return <Activity key={tab.id} mode={page.mode}>
    <DraftChatSidebar source={page.source} bridge={workspace.bridge} sourceId={tab.view.chat.id} />
  </Activity>;
};

const ChatTranscript = (props: ChatTranscriptProps): React.ReactNode => {
  const { workspace, openConfirmation } = props;
  const { hasSavedAshtray, isTranscript } = workspace.conversation;
  const log = !hasSavedAshtray && isTranscript && <div className="chat-log">
    <TranscriptRegion workspace={workspace} openConfirmation={openConfirmation} />
  </div>;
  return <>{log}{workspace.navigation.tabs.map(tab => draftSidebar(tab, props))}</>;
};

export { ChatTranscript };
