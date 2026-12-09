import type { ChatSummary } from "./snapshots";
import { MarkdownPreview } from "./markdown-preview";
import type React from "react";
import { displayName } from "./conversation";
import { hasText } from "#src/shared/text";

const ChatTitle = ({ chat }: { readonly chat?: ChatSummary }): React.ReactNode => {
  const title = displayName(chat);
  if (hasText(chat?.name?.trim()) || hasText(chat?.recordName) || !hasText(chat?.preview.trim())) { return title; }
  return <MarkdownPreview text={title} />;
};

export { ChatTitle };
