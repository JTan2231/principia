import { authoredText, type VideoReference } from "../../src/profile/video-context";
import type { SearchKind, SearchRecord } from "./search";

type Fields = Readonly<Record<string, unknown>>;
type ThreadKind = Extract<SearchKind, "chat" | "activity">;

interface SearchThread {
  readonly id: string;
  readonly kind: ThreadKind;
  readonly parentThreadId?: string;
  readonly firstClientId?: string;
  readonly firstTurnId?: string;
  readonly question?: string;
  readonly forkedDiscussion?: boolean;
  readonly hideUserMessages?: boolean;
  readonly hideStructuredFinals?: boolean;
  readonly videos?: (clientId: string) => readonly VideoReference[];
  readonly implementationClientIds?: ReadonlySet<string>;
}

interface ItemLocation {
  readonly itemId: string;
  readonly turnId?: string;
  readonly timestamp: number;
  readonly path: string;
}

const object = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {};

const strings = (...values: readonly unknown[]): string[] =>
  values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);

const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : [];

const textParts = (content: unknown): string[] => list(content).flatMap(part => {
  const { type, text } = object(part);
  return type === "text" || type === "Text" || type === "input_text" || type === "output_text" ? strings(text) : [];
});

const changedPaths = (changes: unknown): string[] => {
  if (!Array.isArray(changes)) {
    return Object.keys(object(changes));
  }
  return changes.flatMap(change => {
    const { path, kind } = object(change);
    return strings(path, object(kind).move_path);
  });
};

const activityFields = (item: Fields): string[] => {
  switch (item.type) {
    case "commandExecution":
    case "CommandExecution":
      return ["Command", ...strings(item.command, item.cwd, item.status)];
    case "fileChange":
    case "FileChange":
      return ["File changes", ...changedPaths(item.changes)];
    case "reasoning":
    case "Reasoning":
      return ["Reasoning summary", ...strings(...list(item.summary ?? item.summary_text))];
    case "subAgentActivity":
    case "SubAgentActivity":
      return ["Subagent", ...strings(item.kind, item.agentPath ?? item.agent_path, item.agentThreadId ?? item.agent_thread_id)];
    case "collabAgentToolCall":
    case "CollabAgentToolCall":
      return ["Subagent tool", ...strings(item.tool, item.status, ...list(item.receiverThreadIds ?? item.receiver_thread_ids))];
    case "mcpToolCall":
    case "McpToolCall":
      return ["MCP tool", ...strings(item.server, item.tool, item.status)];
    case "dynamicToolCall":
    case "DynamicToolCall":
      return ["Tool call", ...strings(item.namespace, item.tool, item.status)];
    case "webSearch":
    case "WebSearch": {
      const action = object(item.action);
      return ["Web search", ...strings(item.query, action.query, action.url, action.pattern, ...list(action.queries))];
    }
    case "plan":
    case "Plan":
      return ["Proposed plan", ...strings(item.text)];
    case "imageView":
      return ["View image", ...strings(item.path)];
    case "imageGeneration":
    case "ImageGeneration":
      return ["Generate image", ...strings(item.revisedPrompt ?? item.revised_prompt)];
    case "contextCompaction":
    case "ContextCompaction":
      return ["Context compaction"];
    case "enteredReviewMode":
      return ["Review started"];
    case "exitedReviewMode":
      return ["Review ended"];
    case "sleep":
      return ["Wait"];
    default:
      return [];
  }
};

const itemRecord = (item: Fields, thread: SearchThread, location: ItemLocation, implementation = false): SearchRecord | undefined => {
  let kind = thread.kind;
  let fields: string[];
  switch (item.type) {
    case "userMessage":
    case "UserMessage": {
      if (thread.hideUserMessages) {
        return;
      }
      const clientId = item.clientId ?? item.client_id;
      const files = typeof clientId === "string" ? thread.videos?.(clientId) ?? [] : [];
      const filenames = files.map(file => file.name);
      if ((typeof clientId === "string" && clientId === thread.firstClientId) ||
        (typeof clientId !== "string" && location.turnId !== undefined && location.turnId === thread.firstTurnId)) {
        fields = strings(thread.question, ...filenames);
      } else if (typeof clientId === "string" && thread.implementationClientIds?.has(clientId)) {
        fields = ["Approved Ashtray draft."];
      } else {
        fields = strings(authoredText(textParts(item.content).join("\n"), files), ...filenames);
      }
      break;
    }
    case "agentMessage":
    case "AgentMessage": {
      const mode = object(object(item.moderation).display).mode;
      if (mode === "hide" || mode === "block" ||
        (item.phase !== "commentary" && thread.hideStructuredFinals && !implementation)) {
        return;
      }
      if (item.phase === "commentary") {
        kind = "activity";
      }
      fields = strings(item.text ?? textParts(item.content).join("\n"));
      break;
    }
    default:
      kind = "activity";
      fields = activityFields(item);
  }
  if (fields.length > 0) {
    const id = [thread.id, location.turnId, location.itemId].filter(Boolean).join("/");
    return { ...location, fields, id, kind, threadId: thread.id, parentThreadId: thread.parentThreadId };
  }
};

export { itemRecord, list, object, strings, type Fields, type SearchThread, type ThreadKind };
