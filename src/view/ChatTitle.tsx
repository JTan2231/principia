import type { ChatSummary } from "../shared/rpc";
import { MarkdownPreview } from "./Markdown";
import { displayName } from "./conversation";

export function ChatTitle({ chat }: { chat?: ChatSummary }) {
  const title = displayName(chat);
  return chat?.name?.trim() || !chat?.preview.trim() ? title : <MarkdownPreview text={title} />;
}
