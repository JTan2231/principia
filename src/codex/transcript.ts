import type { DeepReadonly } from "#src/shared/readonly";
import type { AshtrayChat, ChatSummary, ChatTurn, Message } from "#src/shared/rpc";
import { TurnActivity, displayActivity, settleActivity } from "./activity";
import type { AgentMessage } from "./ashtray";
import type { UserInput } from "./generated/v2/UserInput";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";

const ASHTRAY_APPROVAL_LABEL = "Approved Ashtray draft.";

const summarize = (thread: Thread, ashtray = false): ChatSummary => (
  {
    historyMode: thread.historyMode,
    id: thread.id,
    model: thread.model ?? null,
    name: thread.name,
    preview: thread.preview,
    projectId: thread.projectId ?? null,
    reasoningEffort: thread.reasoningEffort ?? null,
    updatedAt: thread.updatedAt,
    ...(ashtray && { type: "ashtray" }),
  }
);

type TranscriptMode = "chat" | "drafting" | "implementing";

const displayMessage = (item: ThreadItem, mode: TranscriptMode = "chat"): Message | undefined => {
  if (item.type === "agentMessage") {
    if (mode === "drafting") {
      return displayActivity(item, true);
    }
    return { id: item.id, kind: "assistant", phase: item.phase ?? undefined, text: item.text };
  }
  if (item.type === "userMessage") {
    return {
      id: item.id,
      kind: "user",
      text:
        mode === "implementing"
          ? ASHTRAY_APPROVAL_LABEL
          : item.content.flatMap((content: DeepReadonly<UserInput>) => { if (content.type === "text") { return [content.text]; } return []; }).join("\n"),
      ...(hasText(item.clientId) && { clientId: item.clientId }),
    };
  }
  return displayActivity(item, true);
};

const displayTurn = (turn: Turn, ashtray?: DeepReadonly<AshtrayChat | null>): ChatTurn => {
  const implementing = ashtray?.implementationClientIds?.some((clientId) => matchesClient(turn, clientId)) ?? false;
  const mode = implementing ? "implementing" : (ashtray ? "drafting" : "chat");
  const messages: Message[] = [];
  for (const item of turn.items) {
    const message = displayMessage(item, mode);
    if (message) {
      messages.push(settleActivity(message, turn.status));
    }
  }
  return { id: turn.id, messages, status: turn.status };
};

const matchesClient = (turn: Turn, clientId: string): boolean => 
  turn.items.some((item) => item.type === "userMessage" && item.clientId === clientId)
;

const upsert = (messages: DeepReadonly<readonly Message[]>, message: DeepReadonly<Message>): Message[] => {
  const index = messages.findIndex(
    (current) => current.id === message.id || (Boolean(message.clientId) && current.clientId === message.clientId),
  );
  if (index === -1) {
    return [...messages, message];
  }
  return messages.map((current, position) => { if (position === index) { return message; } return current; });
};

class LiveTranscript {
  private readonly mode: TranscriptMode;

  public readonly draftItems?: Map<string, AgentMessage>;
  private readonly completedItems = new Set<string>();
  private readonly activity: TurnActivity;

  public constructor(mode: TranscriptMode) {
    this.mode = mode;

    this.activity = new TurnActivity(mode === "drafting");
    if (mode === "drafting") {
      this.draftItems = new Map();
    }
  }

  public item(messages: DeepReadonly<readonly Message[]>, item: ThreadItem, completed: boolean, fullSnapshot = false): Message | undefined {
    if (this.completedItems.has(item.id) && !fullSnapshot) {
      return undefined;
    }
    if (completed) {
      this.completedItems.add(item.id);
    }
    if (item.type === "agentMessage" && this.draftItems) {
      if (completed && !this.draftItems.has(item.id)) {
        this.draftItems.set(item.id, item);
      }
      return this.activity.item(item, completed);
    }
    if (item.type !== "agentMessage" && item.type !== "userMessage") {
      return this.activity.item(item, completed);
    }
    const entry = displayMessage(item, this.mode);
    if (completed) {
      return entry;
    }
    const previous = messages.find((message) => message.id === item.id);
    if (!previous) {
      return entry;
    }
    if (previous.kind === "assistant" && entry?.kind === "assistant" && entry.phase && !previous.phase) {
      return { ...previous, phase: entry.phase };
    }
    return undefined;
  }

  public notify(messages: DeepReadonly<readonly Message[]>, method: string, params: Readonly<Record<string, unknown>>): Message | undefined {
    const { itemId, delta } = params;
    if (typeof itemId === "string" && this.completedItems.has(itemId)) {
      return undefined;
    }
    if (method !== "item/agentMessage/delta" || this.draftItems) {
      return this.activity.notify(method, params);
    }
    if (typeof itemId !== "string" || typeof delta !== "string") {
      return undefined;
    }
    const previous = messages.find((message) => message.id === itemId);
    return {
      id: itemId,
      kind: "assistant",
      phase: previous?.kind === "assistant" ? previous.phase : undefined,
      text: (previous?.text ?? "") + delta,
    };
  }
}

export { ASHTRAY_APPROVAL_LABEL, LiveTranscript, displayMessage, displayTurn, matchesClient, summarize, upsert };
