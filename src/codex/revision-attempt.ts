import type { ActivityMessage, AshtrayRevision, TurnStatus } from "#src/shared/rpc";
import type { AgentMessage } from "./ashtray";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { Turn } from "./generated/v2/Turn";
import { TurnActivity } from "./activity";
import { readItemNotification } from "./notifications";
import { settleActivityMessage } from "./activity-message";

interface RevisionAttempt {
  threadId: string;
  draftName: string;
  clientId: string;
  forkId?: string;
  turnRequested: boolean;
  turnId?: string;
  interruptSent: boolean;
  items: Map<string, AgentMessage>;
  projection: TurnActivity;
  activity: Map<string, ActivityMessage>;
  output?: string;
  save?: Promise<void>;
}
const revisionInProgress = (revision: DeepReadonly<AshtrayRevision | undefined>): boolean =>
  revision?.phase === "sending" ||
  revision?.phase === "running" ||
  revision?.phase === "stopping" ||
  revision?.phase === "saving";

const projectItem = (attempt: RevisionAttempt, item: ThreadItem, completed: boolean): ActivityMessage | undefined => {
  if (completed && item.type === "agentMessage" && !attempt.items.has(item.id)) {
    attempt.items.set(item.id, item);
  }
  return attempt.projection.item(item, completed);
};

const settleRevisionActivity = (attempt: RevisionAttempt, status: TurnStatus): void => {
  for (const [id, activity] of attempt.activity) {
    attempt.activity.set(id, settleActivityMessage(activity, status));
  }
};

const createAttempt = (threadId: string, draftName: string): RevisionAttempt => ({
  activity: new Map(),
  clientId: crypto.randomUUID(),
  draftName,
  interruptSent: false,
  items: new Map(),
  projection: new TurnActivity(true),
  threadId,
  turnRequested: false,
});
const readActivity = (
  attempt: RevisionAttempt,
  method: string,
  params: Readonly<Record<string, unknown>>,
): ActivityMessage | undefined => {
  if (method === "item/started" || method === "item/completed") {
    return projectItem(attempt, readItemNotification(params).item, method === "item/completed");
  }
  return attempt.projection.notify(method, params);
};
const projectTurn = (attempt: RevisionAttempt, turn: Turn): void => {
  for (const item of turn.items) {
    const activity = projectItem(attempt, item, turn.status !== "inProgress");
    if (activity) {
      attempt.activity.set(activity.id, activity);
    }
  }
};
export { type RevisionAttempt, createAttempt, projectTurn, readActivity, revisionInProgress, settleRevisionActivity };
