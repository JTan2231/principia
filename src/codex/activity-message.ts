import type { ActivityMessage, Message, TurnStatus } from "#src/shared/rpc";
import { generationStatus, projectItemImages } from "./transcript-images";
import type { CollabAgentTool } from "./generated/v2/CollabAgentTool";
import type { CommandAction as CommandActionPayload } from "./generated/v2/CommandAction";
import type { DeepReadonly } from "#src/shared/readonly";
import type { FileUpdateChange as FileUpdateChangePayload } from "./generated/v2/FileUpdateChange";
import type { ProjectImage } from "./transcript-images";
import type { SubAgentActivityKind } from "./generated/v2/SubAgentActivityKind";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import { hasText } from "#src/shared/text";

type CommandAction = DeepReadonly<CommandActionPayload>;
type FileUpdateChange = DeepReadonly<FileUpdateChangePayload>;

type Status = ActivityMessage["activity"]["status"];

const mcpLabel = "MCP tool";

const commandActionLabels: Record<CommandAction["type"], [string, string]> = {
  listFiles: ["List files", "Listing files"],
  read: ["Read files", "Reading files"],
  search: ["Search files", "Searching files"],
  unknown: ["Command", "Running a command"],
};

const collaborationLabels: Record<CollabAgentTool, [string, string]> = {
  closeAgent: ["Close subagent", "Closing a subagent"],
  followupTask: ["Assign follow-up task", "Assigning a follow-up task to a subagent"],
  interruptAgent: ["Interrupt subagent", "Interrupting a subagent"],
  listAgents: ["List subagents", "Listing subagents"],
  resumeAgent: ["Resume subagent", "Resuming a subagent"],
  sendInput: ["Send subagent input", "Sending input to a subagent"],
  sendMessage: ["Message subagent", "Messaging a subagent"],
  spawnAgent: ["Start subagent", "Starting a subagent"],
  wait: ["Wait for subagents", "Waiting for subagents"],
};

const subAgentLabels: Record<SubAgentActivityKind, string> = {
  completed: "Subagent completed",
  interacted: "Subagent interaction",
  interrupted: "Subagent interrupted",
  started: "Subagent started",
};

const message = (
  { id, text = "" }: Readonly<{ id: string; text?: string | null }>,
  [label, runningLabel]: readonly [string, string],
  status: Status,
): ActivityMessage => ({ activity: { label, runningLabel, status }, id, kind: "activity", text: text ?? "" });

const activityStatus = (value: Status | "inProgress"): Status => {
  if (value === "inProgress") {
    return "running";
  }
  return value;
};

const commandLabels = (actions: readonly CommandAction[]): [string, string] => {
  const action = actions.at(0)?.type;
  if (action && actions.every((entry) => entry.type === action)) {
    return commandActionLabels[action];
  }
  return commandActionLabels.unknown;
};

const fileChangeDetail = ({ path, kind }: FileUpdateChange): string => {
  if (kind.type === "add") {
    return `Add ${path}`;
  }
  if (kind.type === "delete") {
    return `Delete ${path}`;
  }
  if (hasText(kind.move_path)) {
    return `Move ${path} to ${kind.move_path}`;
  }
  return `Update ${path}`;
};

type AgentMessage = DeepReadonly<Extract<ThreadItem, { type: "agentMessage" }>>;
const visibleMessage = (item: AgentMessage): boolean =>
  item.moderation?.display?.mode !== "hide" && item.moderation?.display?.mode !== "block";

const commentary = (
  item: AgentMessage,
  recorded: Status,
): ActivityMessage | undefined => {
  if (item.phase !== "commentary" || !visibleMessage(item)) {
    // oxlint-disable-next-line eslint/no-undefined -- Suppressed and non-commentary messages must not create a visible activity.
    return undefined;
  }
  const entry = message({ id: item.id, text: item.text }, ["Codex update", "Writing an update"], recorded);
  return { ...entry, activity: { ...entry.activity, commentary: true } };
};

const searchDetail = (
  action: Readonly<{ query: string | null; queries: readonly string[] | null }>,
  query: string,
): string => {
  const queries = action.queries?.join("\n");
  if (hasText(queries)) {
    return queries;
  }
  return action.query ?? query;
};

const webActivity = (
  item: DeepReadonly<Pick<Extract<ThreadItem, { type: "webSearch" }>, "id" | "query" | "action">>,
  recorded: Status,
): ActivityMessage => {
  const { id, query, action } = item;
  if (action?.type === "openPage") {
    return message({ id, text: action.url ?? "" }, ["Open web page", "Opening a web page"], recorded);
  }
  if (action?.type === "findInPage") {
    return message(
      { id, text: [action.url, action.pattern].filter(Boolean).join("\n") },
      ["Search web page", "Searching a web page"],
      recorded,
    );
  }
  let detail = query;
  if (action?.type === "search") {
    detail = searchDetail(action, query);
  }
  return message({ id, text: detail }, ["Web search", "Searching the web"], recorded);
};

const basicActivities: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["contextCompaction", ["Context compaction", "Compacting the conversation context"]],
  ["sleep", ["Wait", "Waiting"]],
  ["enteredReviewMode", ["Review started", "Starting the review"]],
  ["exitedReviewMode", ["Review ended", "Finishing the review"]],
]);

const toolName = (namespace: string | null, tool: string): string => {
  if (hasText(namespace)) {
    return `${namespace}/${tool}`;
  }
  return tool;
};
type ToolItem = Extract<
  ThreadItem,
  { type: "commandExecution" | "fileChange" | "mcpToolCall" | "dynamicToolCall" | "collabAgentToolCall" }
>;
// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Tool items contain the pinned recursive JSON result type.
const toolActivity = (item: ToolItem): ActivityMessage => {
  const status = activityStatus(item.status);
  switch (item.type) {
    case "commandExecution": {
      return message({ id: item.id, text: item.command }, commandLabels(item.commandActions), status);
    }
    case "fileChange": {
      return message(
        { id: item.id, text: item.changes.map(fileChangeDetail).join("\n") },
        ["File changes", "Changing files"],
        status,
      );
    }
    case "mcpToolCall": {
      return message({ id: item.id, text: `${item.server}/${item.tool}` }, [mcpLabel, "Using an MCP tool"], status);
    }
    case "dynamicToolCall": {
      return message({ id: item.id, text: toolName(item.namespace, item.tool) }, ["Tool call", "Using a tool"], status);
    }
    case "collabAgentToolCall": {
      return message({ id: item.id }, collaborationLabels[item.tool], status);
    }
    default: {
      throw new Error("Invalid tool activity.");
    }
  }
};

type MediaItem = Extract<ThreadItem, { type: "imageView" | "imageGeneration" | "webSearch" | "subAgentActivity" }>;
const agentStatus = (kind: SubAgentActivityKind): Status => {
  if (kind === "interrupted") {
    return "interrupted";
  }
  return "completed";
};
// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Media result metadata includes recursive upstream JSON.
const mediaActivity = (item: MediaItem, recorded: Status): ActivityMessage => {
  switch (item.type) {
    case "webSearch": {
      return webActivity(item, recorded);
    }
    case "imageView": {
      return message({ id: item.id, text: item.path }, ["View image", "Viewing an image"], recorded);
    }
    case "imageGeneration": {
      const info = generationStatus(item, recorded);
      return message({ id: item.id, text: info.text }, ["Generate image", "Generating an image"], info.status);
    }
    case "subAgentActivity": {
      return message(
        { id: item.id, text: item.agentPath },
        [subAgentLabels[item.kind], "Working with a subagent"],
        agentStatus(item.kind),
      );
    }
    default: {
      throw new Error("Invalid media activity.");
    }
  }
};

const basicActivity = (item: ThreadItem, recorded: Status): ActivityMessage | undefined => {
  const labels = basicActivities.get(item.type);
  if (labels) {
    return message({ id: item.id }, labels, recorded);
  }
  // oxlint-disable-next-line eslint/no-undefined -- This item type has no transcript activity.
  return undefined;
};

const recordedStatus = (item: ThreadItem, completed: boolean): Status => {
  if (completed || typeof item.completedAtMs === "number") {
    return "completed";
  }
  return "running";
};
const activityDetails = (item: ThreadItem, completed: boolean): ActivityMessage | undefined => {
  const recorded = recordedStatus(item, completed);
  switch (item.type) {
    case "agentMessage": {
      return commentary(item, recorded);
    }
    case "reasoning": {
      return message({ id: item.id, text: item.summary.join("\n\n") }, ["Reasoning summary", "Reasoning"], recorded);
    }
    case "plan": {
      return message({ id: item.id, text: item.text }, ["Proposed plan", "Writing a plan"], recorded);
    }
    case "commandExecution":
    case "fileChange":
    case "mcpToolCall":
    case "dynamicToolCall":
    case "collabAgentToolCall": {
      return toolActivity(item);
    }
    case "webSearch":
    case "imageView":
    case "imageGeneration":
    case "subAgentActivity": {
      return mediaActivity(item, recorded);
    }
    case "contextCompaction":
    case "sleep":
    case "enteredReviewMode":
    case "exitedReviewMode":
    case "functionCallOutput":
    case "hookPrompt":
    case "userMessage": {
      return basicActivity(item, recorded);
    }
    default: {
      // oxlint-disable-next-line eslint/no-undefined -- Unknown protocol items have no transcript activity.
      return undefined;
    }
  }
};

const displayActivity = (item: ThreadItem, completed: boolean, projectImage?: ProjectImage): ActivityMessage | undefined => {
  const entry = activityDetails(item, completed);
  if (entry?.activity.status !== "completed" && item.type !== "functionCallOutput") {
    return entry;
  }
  const media = projectItemImages(item, projectImage);
  if (media.images && item.type === "functionCallOutput") {
    const name = toolName(item.namespace, item.name);
    return { ...message({ id: item.id, text: name }, ["Tool output", "Receiving tool output"], "completed"), ...media };
  }
  return entry && { ...entry, ...media };
};

const settleActivityMessage = (entry: DeepReadonly<ActivityMessage>, status: TurnStatus): ActivityMessage => {
  if (status === "inProgress" || entry.activity.status !== "running") {
    return entry;
  }
  return { ...entry, activity: { ...entry.activity, status: "interrupted" } };
};
const settleActivity = (entry: DeepReadonly<Message>, status: TurnStatus): Message => {
  if (entry.kind === "activity") {
    return settleActivityMessage(entry, status);
  }
  return entry;
};

export { displayActivity, mcpLabel, message, settleActivity, settleActivityMessage, visibleMessage };
