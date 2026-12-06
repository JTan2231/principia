import type { ChatSummary } from "./snapshots";
import { hasText } from "#src/shared/text";
import { MarkdownPreview } from "./markdown-preview";
import type React from "react";
import { displayName } from "./conversation";

const ChatTitle = ({ chat }: { readonly chat?: ChatSummary }) : React.ReactNode  => {
  const title = displayName(chat);
  if (hasText(chat?.name?.trim()) || !hasText(chat?.preview.trim())) { return title; }
return <MarkdownPreview text={title} />;
};

export { ChatTitle };
