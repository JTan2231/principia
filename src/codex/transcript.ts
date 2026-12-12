import type { AshtrayChat, ChatSummary, ChatTurn, ChatType, Message } from "#src/shared/rpc";
import { displayActivity, settleActivity } from "./activity-message";
import { nullable, optional } from "./protocol-fields";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectImage } from "./transcript-images";
import type { Thread } from "./generated/v2/Thread";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import { TurnActivity } from "./activity";
import { hasText } from "#src/shared/text";
import { projectItemImages } from "./transcript-images";

type AgentMessage = Extract<ThreadItem, { type: "agentMessage" }>;

const NO_MATCH = -1;
const PREVIEW_LENGTH = 200;
const ASHTRAY_APPROVAL_LABEL = "Approved Ashtray draft.";

const summarize = (thread: Thread, type?: ChatType): ChatSummary => ({
  historyMode: thread.historyMode,
  id: thread.id,
  model: nullable(thread.model),
  name: thread.name,
  path: nullable(thread.path),
  preview: thread.preview,
  projectId: nullable(thread.projectId),
  reasoningEffort: nullable(thread.reasoningEffort),
  updatedAt: thread.updatedAt,
  ...(type && { type }),
});

type TranscriptMode = "chat" | "drafting" | "implementing";

interface DiscussionQuestion {
  readonly question: string;
  readonly imageCount: number;
  readonly firstClientId: string;
}

interface Presentation {
  readonly projectImage?: ProjectImage;
  readonly discussion?: DiscussionQuestion;
}

const userText = (content: DeepReadonly<Extract<ThreadItem, { type: "userMessage" }>["content"]>, mode: TranscriptMode): string => {
  if (mode === "implementing") {
    return ASHTRAY_APPROVAL_LABEL;
  }
  return content
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n");
};

const displayMessage = (
  item: ThreadItem,
  mode: TranscriptMode = "chat",
  { discussion, projectImage }: Presentation = {},
): Message | undefined => {
  if (item.type === "agentMessage") {
    if (mode === "drafting") {
      return displayActivity(item, true, projectImage);
    }
    return { id: item.id, kind: "assistant", ...(item.phase && { phase: item.phase }), text: item.text };
  }
  if (item.type === "userMessage") {
    let firstQuestion = optional<DiscussionQuestion>();
    if (discussion?.firstClientId === item.clientId) {
      firstQuestion = discussion;
    }
    return {
      id: item.id,
      kind: "user",
      text: firstQuestion?.question ?? userText(item.content, mode),
      ...(mode !== "implementing" && projectItemImages(item, projectImage, firstQuestion?.imageCount)),
      ...(hasText(item.clientId) && { clientId: item.clientId }),
    };
  }
  return displayActivity(item, true, projectImage);
};

const matchesClient = (turn: Turn, clientId: string): boolean =>
  turn.items.some((item) => item.type === "userMessage" && item.clientId === clientId);

const transcriptMode = (turn: Turn, ashtray: DeepReadonly<AshtrayChat | null | undefined>): TranscriptMode => {
  if (!ashtray) {
    return "chat";
  }
  if (ashtray.type !== "ashtray-observation" && ashtray.implementationClientIds?.some((clientId) => matchesClient(turn, clientId)) === true) {
    return "implementing";
  }
  return "drafting";
};

const displayTurn = (
  turn: Turn,
  { ashtray, ...presentation }: Presentation & { readonly ashtray?: DeepReadonly<AshtrayChat | null> },
): ChatTurn => {
  const mode = transcriptMode(turn, ashtray);
  const messages: Message[] = [];
  for (const item of turn.items) {
    const message = displayMessage(item, mode, presentation);
    if (message) {
      messages.push(settleActivity(message, turn.status));
    }
  }
  return { id: turn.id, messages, status: turn.status };
};

const upsert = (messages: DeepReadonly<readonly Message[]>, message: DeepReadonly<Message>): Message[] => {
  const index = messages.findIndex(
    (current) => current.id === message.id || (Boolean(message.clientId) && current.clientId === message.clientId),
  );
  if (index === NO_MATCH) {
    return [...messages, message];
  }
  const previous = messages[index];
  if (message.kind === "user" && previous.kind === "user" && previous.images && previous.images.length > 0 &&
      previous.images.length >= (message.images?.length ?? 0)) {
    // Codex can omit media in live echoes. Keep the submitted images and their filenames.
    return messages.with(index, { ...message, images: previous.images });
  }
  return messages.with(index, message);
};

class LiveTranscript {
  private readonly mode: TranscriptMode;
  private readonly presentation: Presentation;

  public readonly draftItems?: Map<string, AgentMessage>;
  private readonly completedItems = new Set<string>();
  private readonly activity: TurnActivity;

  public constructor(mode: TranscriptMode, presentation: Presentation = {}) {
    this.mode = mode;
    this.presentation = presentation;

    this.activity = new TurnActivity(mode === "drafting", presentation.projectImage);
    if (mode === "drafting") {
      this.draftItems = new Map();
    }
  }

  public item(
    messages: DeepReadonly<readonly Message[]>,
    item: ThreadItem,
    update: Readonly<{ completed: boolean; fullSnapshot?: boolean }>,
  ): Message | undefined {
    const { completed, fullSnapshot } = update;
    if (this.completedItems.has(item.id) && fullSnapshot !== true) {
      // oxlint-disable-next-line eslint/no-undefined -- A duplicate completed item has no transcript update.
      return undefined;
    }
    if (completed) {
      this.completedItems.add(item.id);
    }
    if (item.type !== "userMessage" && (item.type !== "agentMessage" || this.draftItems)) {
      return this.activityItem(item, completed);
    }
    return this.mergeText(messages, item, completed);
  }

  private activityItem(item: ThreadItem, completed: boolean): Message | undefined {
    if (completed && item.type === "agentMessage" && this.draftItems && !this.draftItems.has(item.id)) {
      this.draftItems.set(item.id, item);
    }
    return this.activity.item(item, completed);
  }

  private mergeText(
    messages: DeepReadonly<readonly Message[]>,
    item: ThreadItem,
    completed: boolean,
  ): Message | undefined {
    const entry = displayMessage(item, this.mode, this.presentation);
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
    // oxlint-disable-next-line eslint/no-undefined -- The existing incomplete message already contains this phase.
    return undefined;
  }

  public notify(
    messages: DeepReadonly<readonly Message[]>,
    method: string,
    params: Readonly<Record<string, unknown>>,
  ): Message | undefined {
    const { itemId, delta } = params;
    if (typeof itemId === "string" && this.completedItems.has(itemId)) {
      // oxlint-disable-next-line eslint/no-undefined -- A completed item ignores later deltas.
      return undefined;
    }
    if (method !== "item/agentMessage/delta" || this.draftItems) {
      return this.activity.notify(method, params);
    }
    if (typeof itemId !== "string" || typeof delta !== "string") {
      // oxlint-disable-next-line eslint/no-undefined -- A malformed delta has no display message.
      return undefined;
    }
    const previous = messages.find((message) => message.id === itemId);
    return {
      id: itemId,
      kind: "assistant",
      ...(previous?.kind === "assistant" && { phase: previous.phase }),
      text: (previous?.text ?? "") + delta,
    };
  }
}

export { ASHTRAY_APPROVAL_LABEL, type DiscussionQuestion, LiveTranscript, PREVIEW_LENGTH, displayMessage, displayTurn, matchesClient, summarize, upsert };
