import { commentaryLabel, displayActivity, mcpLabel, message } from "./activity-message";
import type { ActivityMessage } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ProjectImage } from "./transcript-images";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import { isObject } from "./rpc-requests";

const steps = { completed: "Completed", inProgress: "In progress", pending: "Pending" };
interface PlanStep {
  readonly step: string;
  readonly status: keyof typeof steps;
}

const isPlanStep = (step: unknown): step is PlanStep =>
  isObject(step) &&
  typeof step.step === "string" &&
  (step.status === "completed" || step.status === "inProgress" || step.status === "pending");

const planStatus = (plan: readonly PlanStep[]): "running" | "completed" => {
  if (plan.every((step) => step.status === "completed")) {
    return "completed";
  }
  return "running";
};
const planProgress = (params: Readonly<Record<string, unknown>>): ActivityMessage | undefined => {
  const plan: unknown = params.plan;
  if (
    typeof params.turnId === "string" &&
    Array.isArray(plan) &&
    plan.length > 0 &&
    plan.every((step: unknown) => isPlanStep(step))
  ) {
    const lines = plan.map((step: PlanStep) => `${steps[step.status]}: ${step.step}`);
    if (typeof params.explanation === "string" && params.explanation) {
      lines.unshift(params.explanation);
    }
    const descriptor = { id: `plan-update:${params.turnId}`, text: lines.join("\n") };
    const labels = ["Plan progress", "Working through the plan"] as const;
    return message(descriptor, labels, planStatus(plan));
  }
  // oxlint-disable-next-line eslint/no-undefined -- An invalid plan produces no transcript update.
  return undefined;
};

class TurnActivity {
  private readonly structured: boolean;
  private readonly projectImage?: ProjectImage;

  private readonly entries = new Map<string, ActivityMessage>();
  private readonly reasoning = new Map<string, Map<number, string>>();

  public constructor(structured = false, projectImage?: ProjectImage) {
    this.structured = structured;
    this.projectImage = projectImage;
  }

  public item(item: ThreadItem, completed: boolean): ActivityMessage | undefined {
    if (item.type !== "agentMessage" || this.structured) {
      const entry = displayActivity(item, completed, this.projectImage);
      const previous = this.entries.get(item.id);
      if (entry && (entry.activity.status !== "running" || !previous)) {
        if (item.type === "reasoning") {
          this.updateReasoning(item, entry);
        }
        return this.store(entry);
      }
      if (!entry && completed && previous?.activity.label === commentaryLabel) {
        return this.store(message({ id: item.id }, [commentaryLabel, "Writing an update"], "completed"));
      }
    }
    // oxlint-disable-next-line eslint/no-undefined -- Filtered or repeated items produce no transcript update.
    return undefined;
  }

  private updateReasoning(
    item: DeepReadonly<Extract<ThreadItem, { type: "reasoning" }>>,
    entry: DeepReadonly<ActivityMessage>,
  ): void {
    if (entry.activity.status === "running") {
      this.reasoning.set(item.id, new Map(item.summary.map((summary, index) => [index, summary])));
    } else {
      this.reasoning.delete(item.id);
    }
  }

  public notify(method: string, params: Readonly<Record<string, unknown>>): ActivityMessage | undefined {
    if (method === "turn/plan/updated") {
      return planProgress(params);
    }
    const { itemId } = params;
    if (typeof itemId === "string") {
      const entry = this.entries.get(itemId);
      if (!entry || entry.activity.status === "running") {
        return this.itemDelta(method, itemId, params);
      }
    }
    // oxlint-disable-next-line eslint/no-undefined -- Ignore deltas without a live item.
    return undefined;
  }
  private itemDelta(
    method: string,
    itemId: string,
    params: Readonly<Record<string, unknown>>,
  ): ActivityMessage | undefined {
    const { delta, summaryIndex } = params;
    if (method === "item/reasoning/summaryPartAdded") {
      return this.summaryDelta(itemId, summaryIndex, "");
    }
    if (method === "item/reasoning/summaryTextDelta" && typeof delta === "string") {
      return this.summaryDelta(itemId, summaryIndex, delta);
    }
    return this.textDelta(method, itemId, params);
  }

  private textDelta(
    method: string,
    itemId: string,
    params: Readonly<Record<string, unknown>>,
  ): ActivityMessage | undefined {
    const { delta } = params;
    const entry = this.entries.get(itemId);
    if (method === "item/plan/delta" && typeof delta === "string") {
      return this.store(
        message({ id: itemId, text: (entry?.text ?? "") + delta }, ["Proposed plan", "Writing a plan"], "running"),
      );
    }
    if (
      method === "item/agentMessage/delta" &&
      this.structured &&
      entry?.activity.label === commentaryLabel &&
      typeof delta === "string"
    ) {
      return this.store({ ...entry, text: entry.text + delta });
    }
    if (
      method === "item/mcpToolCall/progress" &&
      entry?.activity.label === mcpLabel &&
      typeof params.message === "string"
    ) {
      return this.store({ ...entry, text: [entry.text.split("\n")[0], params.message].join("\n") });
    }
    // oxlint-disable-next-line eslint/no-undefined -- Ignore notifications for other item types.
    return undefined;
  }

  private summaryDelta(itemId: string, index: unknown, delta: string): ActivityMessage | undefined {
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) {
      // oxlint-disable-next-line eslint/no-undefined -- The event does not identify a reasoning summary part.
      return undefined;
    }
    const parts = this.reasoning.get(itemId) ?? new Map<number, string>();
    parts.set(index, (parts.get(index) ?? "") + delta);
    this.reasoning.set(itemId, parts);
    const text = [...parts]
      .toSorted(([first]: readonly [number, string], [second]: readonly [number, string]) => first - second)
      .map(([, part]: readonly [number, string]) => part)
      .join("\n\n");
    return this.store(message({ id: itemId, text }, ["Reasoning summary", "Reasoning"], "running"));
  }

  private store(entry: DeepReadonly<ActivityMessage>): ActivityMessage {
    this.entries.set(entry.id, entry);
    return entry;
  }
}

export { TurnActivity };
