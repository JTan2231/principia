import type { AshtrayChat, ChatSummary, ChatTurn, Message } from "../shared/rpc";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";

export const ASHTRAY_APPROVAL_LABEL = "Approved Ashtray draft.";

export function summarize(thread: Thread, ashtray = false): ChatSummary {
  return {
    id: thread.id,
    name: thread.name,
    preview: thread.preview,
    updatedAt: thread.updatedAt,
    historyMode: thread.historyMode,
    model: thread.model ?? null,
    reasoningEffort: thread.reasoningEffort ?? null,
    projectId: thread.projectId ?? null,
    ...(ashtray ? { type: "ashtray" } : {}),
  };
}

export function displayMessage(item: ThreadItem, implementing = false): Message | undefined {
  if (item.type === "agentMessage") {
    return { id: item.id, kind: "assistant", text: item.text };
  }
  if (item.type === "userMessage") {
    return {
      id: item.id,
      kind: "user",
      text: implementing ? ASHTRAY_APPROVAL_LABEL :
        item.content.flatMap((content) => content.type === "text" ? [content.text] : []).join("\n"),
      ...(item.clientId ? { clientId: item.clientId } : {}),
    };
  }
  if (implementing && item.type === "commandExecution") {
    return { id: item.id, kind: "activity", text: activityMarkdown(`Command (${activityStatus(item.status)})`, item.command) };
  }
  if (implementing && item.type === "fileChange") {
    const paths = item.changes.map(change => change.path).join("\n");
    return { id: item.id, kind: "activity", text: activityMarkdown(`File changes (${activityStatus(item.status)})`, paths) };
  }
  return undefined;
}

function activityMarkdown(label: string, literal: string) {
  let fenceLength = 3;
  for (const match of literal.matchAll(/~+/gu)) {
    fenceLength = Math.max(fenceLength, match[0].length + 1);
  }
  const fence = "~".repeat(fenceLength);
  return `${label}\n\n${fence}\n${literal}\n${fence}`;
}

function activityStatus(status: "inProgress" | "completed" | "failed" | "declined") {
  return status === "inProgress" ? "in progress" : status;
}

export function displayTurn(turn: Turn, ashtray?: AshtrayChat | null): ChatTurn {
  const implementing = ashtray?.implementationClientIds?.some(clientId => matchesClient(turn, clientId)) ?? false;
  const messages: Message[] = [];
  for (const item of turn.items) {
    if (ashtray && !implementing && item.type === "agentMessage") continue;
    const message = displayMessage(item, implementing);
    if (message) messages.push(message);
  }
  return { id: turn.id, status: turn.status, messages };
}

export function matchesClient(turn: Turn, clientId: string): boolean {
  return turn.items.some((item) => item.type === "userMessage" && item.clientId === clientId);
}

export function upsert(messages: Message[], message: Message): Message[] {
  const index = messages.findIndex((current) =>
    current.id === message.id || (Boolean(message.clientId) && current.clientId === message.clientId));
  if (index === -1) return [...messages, message];
  return messages.map((current, position) => position === index ? message : current);
}
