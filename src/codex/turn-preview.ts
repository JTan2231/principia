import { displayActivity, visibleMessage } from "./activity-message";
import type { ActiveTurn } from "#src/shared/active-jobs";
import type { DeepReadonly } from "#src/shared/readonly";
import { PREVIEW_LENGTH } from "./transcript";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";

const previewText = (text: string): string => {
  const line = text.trim().replaceAll(/\s+/gu, " ");
  if (line.length > PREVIEW_LENGTH) {
    return `${line.slice(0, PREVIEW_LENGTH).toWellFormed()}…`;
  }
  return line;
};

class TurnPreview {
  private readonly structured: boolean;
  private readonly seen = new Set<string>();
  private latestAction?: string;
  private startedAt?: number;
  public updates: Pick<ActiveTurn, "activity" | "message"> = {};

  public constructor(structured: boolean, turn: Turn) {
    this.structured = structured;
    for (const item of turn.items) {
      this.record(item, typeof item.completedAtMs === "number");
    }
  }

  public record(item: ThreadItem, completed: boolean, startedAt?: number): boolean {
    if (item.type === "agentMessage") {
      return completed && this.recordMessage(item);
    }
    if (item.type !== "commandExecution" && item.type !== "collabAgentToolCall" && item.type !== "subAgentActivity") {
      return false;
    }
    if (item.type === "commandExecution" && item.source === "userShell") { return false; }
    return this.acceptAction(item.id, completed, item.startedAtMs ?? startedAt) && this.recordAction(item, completed);
  }

  private recordMessage(item: DeepReadonly<Extract<ThreadItem, { type: "agentMessage" }>>): boolean {
    if (!visibleMessage(item) || (this.structured && item.phase !== "commentary") || this.seen.has(item.id)) {
      return false;
    }
    this.seen.add(item.id);
    const message = previewText(item.text);
    if (!message || message === this.updates.message) { return false; }
    this.updates = { ...this.updates, message };
    return true;
  }

  private acceptAction(id: string, completed: boolean, startedAt?: number): boolean {
    // Actions can overlap. Only the latest action can update its status.
    if (this.seen.has(id)) { return completed && id === this.latestAction; }
    this.seen.add(id);
    if (typeof startedAt === "number" && typeof this.startedAt === "number" && startedAt < this.startedAt) {
      return false;
    }
    this.latestAction = id;
    this.startedAt = startedAt;
    return true;
  }

  private recordAction(item: ThreadItem, completed: boolean): boolean {
    const entry = displayActivity(item, completed);
    if (!entry) { return false; }
    const activity = {
      label: entry.activity.label,
      // The event label already describes the agent's state, such as "Subagent started".
      ...(item.type !== "subAgentActivity" && { status: entry.activity.status }),
      text: previewText(entry.text),
    };
    const previous = this.updates.activity;
    if (previous?.label === activity.label && previous.status === activity.status && previous.text === activity.text) { return false; }
    this.updates = { ...this.updates, activity };
    return true;
  }
}

export { TurnPreview };
