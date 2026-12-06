import type { ActivityMessage, Message, TurnStatus } from "../shared/rpc";
import type { CollabAgentTool } from "./generated/v2/CollabAgentTool";
import type { CommandAction } from "./generated/v2/CommandAction";
import type { FileUpdateChange } from "./generated/v2/FileUpdateChange";
import type { SubAgentActivityKind } from "./generated/v2/SubAgentActivityKind";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import { isObject } from "./transport";

type Status = ActivityMessage["activity"]["status"];

const commentaryLabel = "Codex update";
const mcpLabel = "MCP tool";

const commandActionLabels: Record<CommandAction["type"], [string, string]> = {
  read: ["Read files", "Reading files"],
  listFiles: ["List files", "Listing files"],
  search: ["Search files", "Searching files"],
  unknown: ["Command", "Running a command"],
};

const collaborationLabels: Record<CollabAgentTool, [string, string]> = {
  spawnAgent: ["Start subagent", "Starting a subagent"],
  sendInput: ["Send subagent input", "Sending input to a subagent"],
  resumeAgent: ["Resume subagent", "Resuming a subagent"],
  wait: ["Wait for subagents", "Waiting for subagents"],
  closeAgent: ["Close subagent", "Closing a subagent"],
  sendMessage: ["Message subagent", "Messaging a subagent"],
  followupTask: ["Assign follow-up task", "Assigning a follow-up task to a subagent"],
  interruptAgent: ["Interrupt subagent", "Interrupting a subagent"],
  listAgents: ["List subagents", "Listing subagents"],
};

const subAgentLabels: Record<SubAgentActivityKind, string> = {
  started: "Subagent started",
  interacted: "Subagent interaction",
  interrupted: "Subagent interrupted",
  completed: "Subagent completed",
};

function message(id: string, label: string, runningLabel: string, status: Status, text = ""): ActivityMessage {
  return { id, kind: "activity", text, activity: { label, runningLabel, status } };
}

function activityStatus(value: Status | "inProgress"): Status {
  return value === "inProgress" ? "running" : value;
}

function commandLabels(actions: CommandAction[]): [string, string] {
  const action = actions.at(0)?.type;
  return action && actions.every(entry => entry.type === action) ? commandActionLabels[action] : commandActionLabels.unknown;
}

function fileChangeDetail({ path, kind }: FileUpdateChange): string {
  if (kind.type === "add") return `Add ${path}`;
  if (kind.type === "delete") return `Delete ${path}`;
  return kind.move_path ? `Move ${path} to ${kind.move_path}` : `Update ${path}`;
}

function commentary(item: Extract<ThreadItem, { type: "agentMessage" }>, recorded: Status): ActivityMessage | undefined {
  if (item.phase !== "commentary" || item.moderation?.display?.mode === "hide" ||
      item.moderation?.display?.mode === "block") return undefined;
  return message(item.id, commentaryLabel, "Writing an update", recorded, item.text);
}

function webActivity(item: Extract<ThreadItem, { type: "webSearch" }>, recorded: Status): ActivityMessage {
  const { id, query, action } = item;
  if (action?.type === "openPage") return message(id, "Open web page", "Opening a web page", recorded, action.url ?? "");
  if (action?.type === "findInPage") {
    return message(id, "Search web page", "Searching a web page", recorded,
      [action.url, action.pattern].filter(Boolean).join("\n"));
  }
  const search = action?.type === "search" ? action : undefined;
  const queries = search?.queries?.join("\n");
  const detail = queries && queries.length > 0 ? queries : search?.query ?? query;
  return message(id, "Web search", "Searching the web", recorded, detail);
}

export function displayActivity(item: ThreadItem, completed: boolean): ActivityMessage | undefined {
  const recorded = completed || typeof item.completedAtMs === "number" ? "completed" : "running";
  switch (item.type) {
    case "agentMessage":
      return commentary(item, recorded);
    case "reasoning":
      return message(item.id, "Reasoning summary", "Reasoning", recorded, item.summary.join("\n\n"));
    case "plan":
      return message(item.id, "Proposed plan", "Writing a plan", recorded, item.text);
    case "commandExecution": {
      const [label, runningLabel] = commandLabels(item.commandActions);
      return message(item.id, label, runningLabel, activityStatus(item.status), item.command);
    }
    case "fileChange":
      return message(item.id, "File changes", "Changing files", activityStatus(item.status),
        item.changes.map(fileChangeDetail).join("\n"));
    case "mcpToolCall":
      return message(item.id, mcpLabel, "Using an MCP tool", activityStatus(item.status), `${item.server}/${item.tool}`);
    case "dynamicToolCall":
      return message(item.id, "Tool call", "Using a tool", activityStatus(item.status),
        item.namespace ? `${item.namespace}/${item.tool}` : item.tool);
    case "collabAgentToolCall": {
      const [label, runningLabel] = collaborationLabels[item.tool];
      return message(item.id, label, runningLabel, activityStatus(item.status));
    }
    case "subAgentActivity":
      return message(item.id, subAgentLabels[item.kind], "Working with a subagent",
        item.kind === "interrupted" ? "interrupted" : "completed", item.agentPath);
    case "webSearch":
      return webActivity(item, recorded);
    case "imageView":
      return message(item.id, "View image", "Viewing an image", recorded, item.path);
    case "imageGeneration":
      return message(item.id, "Generate image", "Generating an image",
        item.failure ? "failed" : recorded, item.savedPath);
    case "contextCompaction":
      return message(item.id, "Context compaction", "Compacting the conversation context", recorded);
    case "sleep":
      return message(item.id, "Wait", "Waiting", recorded);
    case "enteredReviewMode":
      return message(item.id, "Review started", "Starting the review", recorded);
    case "exitedReviewMode":
      return message(item.id, "Review ended", "Finishing the review", recorded);
    case "functionCallOutput":
    case "hookPrompt":
    case "userMessage":
      return undefined;
    default:
      return undefined;
  }
}

export function settleActivity(entry: ActivityMessage, turnStatus: TurnStatus): ActivityMessage;
export function settleActivity(entry: Message, turnStatus: TurnStatus): Message;
export function settleActivity(entry: Message, turnStatus: TurnStatus): Message {
  if (turnStatus === "inProgress" || entry.kind !== "activity" || entry.activity.status !== "running") return entry;
  return { ...entry, activity: { ...entry.activity, status: "interrupted" } };
}

function planProgress(params: Record<string, unknown>): ActivityMessage | undefined {
  if (typeof params.turnId !== "string" || !Array.isArray(params.plan)) return undefined;
  const steps: unknown[] = params.plan;
  if (steps.length === 0) return undefined;
  const lines: string[] = [];
  if (typeof params.explanation === "string" && params.explanation) lines.push(params.explanation);
  let done = true;
  for (const step of steps) {
    if (!isObject(step) || typeof step.step !== "string") return undefined;
    switch (step.status) {
      case "completed":
        lines.push(`Completed: ${step.step}`);
        break;
      case "inProgress":
        lines.push(`In progress: ${step.step}`);
        done = false;
        break;
      case "pending":
        lines.push(`Pending: ${step.step}`);
        done = false;
        break;
      default:
        return undefined;
    }
  }
  return message(`plan-update:${params.turnId}`, "Plan progress", "Working through the plan",
    done ? "completed" : "running", lines.join("\n"));
}

export class TurnActivity {
  private readonly entries = new Map<string, ActivityMessage>();
  private readonly reasoning = new Map<string, Map<number, string>>();

  constructor(private readonly structured = false) {}

  item(item: ThreadItem, completed: boolean): ActivityMessage | undefined {
    if (item.type === "agentMessage" && !this.structured) return undefined;
    const entry = displayActivity(item, completed);
    const previous = this.entries.get(item.id);
    if (!entry) {
      // The final item can suppress commentary whose text was available while streaming.
      return completed && previous?.activity.label === commentaryLabel
        ? this.store(message(item.id, commentaryLabel, "Writing an update", "completed"))
        : undefined;
    }
    if (entry.activity.status === "running" && previous) return undefined;
    if (item.type === "reasoning") {
      if (entry.activity.status === "running") {
        this.reasoning.set(item.id, new Map(item.summary.map((summary, index) => [index, summary])));
      } else {
        this.reasoning.delete(item.id);
      }
    }
    return this.store(entry);
  }

  notify(method: string, params: Record<string, unknown>): ActivityMessage | undefined {
    if (method === "turn/plan/updated") return planProgress(params);
    const { itemId, delta, summaryIndex } = params;
    if (typeof itemId !== "string") return undefined;
    const entry = this.entries.get(itemId);
    if (entry && entry.activity.status !== "running") return undefined;
    switch (method) {
      case "item/reasoning/summaryPartAdded":
        return this.summaryDelta(itemId, summaryIndex, "");
      case "item/reasoning/summaryTextDelta":
        return typeof delta === "string" ? this.summaryDelta(itemId, summaryIndex, delta) : undefined;
      case "item/plan/delta":
        if (typeof delta !== "string") return undefined;
        return this.store(message(itemId, "Proposed plan", "Writing a plan", "running", (entry?.text ?? "") + delta));
      case "item/agentMessage/delta":
        if (!this.structured || entry?.activity.label !== commentaryLabel || typeof delta !== "string") return undefined;
        return this.store({ ...entry, text: entry.text + delta });
      case "item/mcpToolCall/progress":
        if (entry?.activity.label !== mcpLabel || typeof params.message !== "string") return undefined;
        return this.store({ ...entry, text: [entry.text.split("\n", 1)[0], params.message].join("\n") });
      default:
        return undefined;
    }
  }

  private summaryDelta(itemId: string, index: unknown, delta: string): ActivityMessage | undefined {
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) return undefined;
    const parts = this.reasoning.get(itemId) ?? new Map<number, string>();
    parts.set(index, (parts.get(index) ?? "") + delta);
    this.reasoning.set(itemId, parts);
    const text = [...parts].toSorted(([first], [second]) => first - second).map(([, part]) => part).join("\n\n");
    return this.store(message(itemId, "Reasoning summary", "Reasoning", "running", text));
  }

  private store(entry: ActivityMessage): ActivityMessage {
    this.entries.set(entry.id, entry);
    return entry;
  }
}
