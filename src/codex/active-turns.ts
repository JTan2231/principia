import type { ActiveTurn } from "#src/shared/active-jobs";
import type { Methods } from "./rpc-methods";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";
import { readTurnNotification } from "./notifications";

type TurnOrigin = Pick<ActiveTurn, "label" | "chatId">;
type StartResult = Methods["turn/start"][1];

interface PendingStart {
  readonly origin: TurnOrigin;
  readonly completed: Set<string>;
}

const turnKey = (threadId: string, turnId: string): string => JSON.stringify([threadId, turnId]);

type TurnDetails = Omit<ActiveTurn, "threadId" | "turnId">;
const delegateOrigin = (parent: ActiveTurn): TurnDetails => ({
  chatId: parent.chatId, label: "Delegated agent", parentLabel: parent.label,
  parentThreadId: parent.threadId, parentTurnId: parent.turnId,
});

// This registry belongs to one app-server connection. A turn can outlive the submission that started it.
class ActiveTurns {
  private readonly turns = new Map<string, ActiveTurn>();
  private readonly starts = new Map<string, PendingStart>();
  private readonly parents = new Map<string, { threadId: string; turnId?: string; turn?: ActiveTurn }>();
  private readonly changed: () => void;

  public constructor(changed: () => void) {
    this.changed = changed;
  }

  public list(): ActiveTurn[] {
    return [...this.turns.values()];
  }

  public async start(threadId: string, origin: TurnOrigin, request: () => Promise<StartResult>): Promise<StartResult> {
    const start: PendingStart = { completed: new Set(), origin };
    this.starts.set(threadId, start);
    try {
      const result = await request();
      // The server can send the terminal notification before the turn/start response.
      if (this.starts.get(threadId) === start && !start.completed.has(result.turn.id)) {
        this.record(threadId, result.turn);
      }
      return result;
    } finally {
      if (this.starts.get(threadId) === start) {
        this.starts.delete(threadId);
      }
    }
  }

  public receive(method: string, params: unknown): void {
    if (!isObject(params)) {
      return;
    }
    if (method === "turn/started" || method === "turn/completed") {
      const { threadId, turn } = readTurnNotification(params);
      this.record(threadId, turn);
    } else if (method === "thread/started" && isObject(params.thread)) {
      this.recordParent(params.thread);
    } else if (method === "item/completed" && isObject(params.item) && params.item.type === "subAgentActivity" && params.item.kind === "started") {
      this.recordLaunch(params);
    } else if ((method === "thread/closed" || method === "thread/deleted") && typeof params.threadId === "string") {
      this.removeThread(params.threadId);
    }
  }

  private recordParent(thread: Readonly<Record<string, unknown>>): void {
    if (typeof thread.id !== "string" || typeof thread.parentThreadId !== "string") {
      return;
    }
    const parent = this.list().find((turn) => turn.threadId === thread.parentThreadId);
    if (parent) {
      this.setParent(thread.id, parent);
    } else if (!this.parents.has(thread.id)) {
      this.parents.set(thread.id, { threadId: thread.parentThreadId });
    }
  }

  private recordLaunch(params: Readonly<Record<string, unknown>>): void {
    const { item, threadId, turnId } = params;
    if (!isObject(item) || typeof item.agentThreadId !== "string" || typeof threadId !== "string" || typeof turnId !== "string") {
      return;
    }
    const parent = this.turns.get(turnKey(threadId, turnId));
    if (parent) {
      this.setParent(item.agentThreadId, parent);
    } else if (this.parents.get(item.agentThreadId)?.turnId !== turnId) {
      this.parents.set(item.agentThreadId, { threadId, turnId });
    }
  }

  private setParent(threadId: string, parent: ActiveTurn): void {
    this.parents.set(threadId, { threadId: parent.threadId, turn: parent, turnId: parent.turnId });
    // A child turn notification can arrive before its parent thread or launch notification.
    for (const [key, child] of this.turns) {
      if (child.threadId === threadId && (child.parentTurnId !== parent.turnId || child.parentThreadId !== parent.threadId)) {
        this.turns.set(key, { ...child, ...delegateOrigin(parent) });
        this.changed();
      }
    }
  }

  private record(threadId: string, turn: Turn): void {
    const start = this.starts.get(threadId);
    const key = turnKey(threadId, turn.id);
    if (turn.status !== "inProgress") {
      start?.completed.add(turn.id);
      if (this.turns.delete(key)) {
        this.changed();
      }
    } else if (!this.turns.has(key)) {
      const origin = start?.origin ?? this.delegate(threadId, turn);
      this.turns.set(key, { ...origin, threadId, turnId: turn.id });
      this.changed();
    }
  }

  private parent(threadId: string, turn: Turn): ActiveTurn | undefined {
    const launch = this.parents.get(threadId);
    if (launch?.turn && launch.turnId === turn.rootTurnId) {
      return launch.turn;
    }
    if (launch) {
      const current = this.list().find(active => active.threadId === launch.threadId);
      const parent = current ?? launch.turn;
      if (parent) { return parent; }
    }
    return this.list().find(active => active.turnId === turn.rootTurnId && active.threadId !== threadId);
  }

  private delegate(threadId: string, turn: Turn): TurnDetails {
    const parent = this.parent(threadId, turn);
    if (parent) { return delegateOrigin(parent); }
    const launch = this.parents.get(threadId);
    const parentTurnId = launch?.turnId ?? turn.rootTurnId;
    if (launch || (hasText(parentTurnId) && parentTurnId !== turn.id)) {
      return { label: "Delegated agent", parentThreadId: launch?.threadId, ...(hasText(parentTurnId) && { parentTurnId }) };
    }
    return { chatId: threadId, label: "Codex turn" };
  }

  private removeThread(threadId: string): void {
    this.parents.delete(threadId);
    this.starts.delete(threadId);
    for (const turn of this.turns.values()) {
      if (turn.threadId === threadId) {
        this.turns.delete(turnKey(turn.threadId, turn.turnId));
        this.changed();
      }
    }
  }
}

export { ActiveTurns, type TurnOrigin };
