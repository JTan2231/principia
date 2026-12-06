import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import type React from "react";
import { labels } from "./labels";

const Welcome = ({ workspace }: { readonly workspace: ChatWorkspace }) : React.ReactNode  => {
  const { isAshtray, isNewChat, isArchiveLanding } = workspace.conversation;
  if (isNewChat) {
    let iconName: "matrix" | "brand" = "brand";
if (isAshtray) { iconName = "matrix"; }
return <section className="welcome" aria-labelledby="welcome-title">
      <span className="welcome-mark"><Icon name={iconName} size={32} /></span>
      <h1 id="welcome-title">{isAshtray ? "Draft system changes" : "Start a conversation"}</h1>
    </section>;
  }
  if (isArchiveLanding) {
    let historyHint = "Archived chats appear here.";
if ((workspace.feeds.chats.length > 0)) { historyHint = "Select a chat from history."; }
return <section className="welcome" aria-labelledby="archive-title">
      <span className="welcome-mark"><Icon name="archive" size={30} /></span>
      <h1 id="archive-title">{labels.archivedChats}</h1>
      <p>{historyHint}</p>
    </section>;
  }
  return null;
};

export { Welcome };
