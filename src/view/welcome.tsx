import type { ChatWorkspace } from "./use-chat-workspace";
import { Icon } from "./icon";
import React from "react";

const chatWelcome: { readonly icon: "brand" | "matrix"; readonly heading: string } = { heading: "Start a conversation", icon: "brand" };
const welcomes = {
  ashtray: { heading: "Draft system changes", icon: "matrix" },
  "ashtray-observation": { heading: "Observe system connections", icon: "matrix" },
  chat: chatWelcome,
} as const;

const Welcome = ({ workspace }: { readonly workspace: ChatWorkspace }): React.ReactNode => {
  const { chatType, isNewChat } = workspace.conversation;
  if (!isNewChat) { return false; }
  const welcome = welcomes[chatType];
  const welcomeMark = <span className="welcome-mark"><Icon name={welcome.icon} size={32} /></span>;
  return <section className="welcome" aria-labelledby="welcome-title">
    {welcomeMark}
    <h1 id="welcome-title">{welcome.heading}</h1>
  </section>;
};

export { Welcome };
