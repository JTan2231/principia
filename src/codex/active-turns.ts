import { accepted, currentOrigin, preparing, rememberDelegate } from "#devices/origins";
import { readItemNotification, readTurnNotification } from "./notifications";
import type { ActiveTurn } from "#src/shared/active-jobs";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Methods } from "./rpc-methods";
import type { Turn } from "./generated/v2/Turn";
import { TurnPreview } from "./turn-preview";
import { hasText } from "#src/shared/text";
import { isObject } from "./rpc-requests";

type TurnOrigin = Pick<ActiveTurn, "label" | "chatId" | "deviceId" | "profileId" | "requesterId">;
type StartResult = Methods["turn/start"][1];

interface StartOptions {
  readonly clientId?: string | null;
  readonly origin: TurnOrigin;
  readonly structured: boolean;
}

interface PendingStart extends StartOptions {
  readonly completed: Set<string>;
}

interface TrackedTurn {
  info: ActiveTurn;
  readonly preview: TurnPreview;
}

const turnKey = (threadId: string, turnId: string): string => JSON.stringify([threadId, turnId]);

type TurnDetails = Omit<ActiveTurn, "threadId" | "turnId">;
const delegateOrigin = (parent: ActiveTurn): TurnDetails => ({
  chatId: parent.chatId, deviceId: parent.deviceId, label: "Delegated agent", parentLabel: parent.label,
  parentThreadId: parent.threadId, parentTurnId: parent.turnId, profileId: parent.profileId, requesterId: parent.requesterId,
});

// This registry belongs to one app-server connection. A turn can outlive the submission that started it.
class ActiveTurns {
  private readonly turns = new Map<string, TrackedTurn>();
  private readonly starts = new Map<string, PendingStart>();
  private readonly parents = new Map<string, { threadId: string; turnId?: string; turn?: ActiveTurn }>();
  private readonly changed: () => void;

  public constructor(changed: () => void) {
    this.changed = changed;
  }

  public list(): ActiveTurn[] {
    return Array.from(this.turns.values(), ({ info, preview }: DeepReadonly<TrackedTurn>) => ({ ...info, ...preview.updates }));
  }

  private async finishStart(threadId: string, start: DeepReadonly<PendingStart>, turn: Turn): Promise<void> {
    // The server can send the terminal notification before the turn/start response.
    if (this.starts.get(threadId) === start && !start.completed.has(turn.id)) {
      this.record(threadId, turn);
    }
    await accepted(threadId, start.clientId, turn.id, start.origin);
  }

  public async start(threadId: string, options: StartOptions, request: () => Promise<StartResult>): Promise<StartResult> {
    const identity = currentOrigin();
    await preparing(threadId, options.clientId, identity);
    const start: PendingStart = { ...options, completed: new Set(), origin: { ...options.origin, ...identity } };
    this.starts.set(threadId, start);
    try {
      const result = await request();
      await this.finishStart(threadId, start, result.turn);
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
    } else if (method === "item/started" || method === "item/completed") {
      this.recordItem(params, method === "item/completed");
    } else if ((method === "thread/closed" || method === "thread/deleted") && typeof params.threadId === "string") {
      this.removeThread(params.threadId);
    }
  }

  private recordParent(thread: Readonly<Record<string, unknown>>): void {
    if (typeof thread.id !== "string" || typeof thread.parentThreadId !== "string") {
      return;
    }
    const parent = this.forThread(thread.parentThreadId);
    if (parent) {
      this.setParent(thread.id, parent);
    } else if (!this.parents.has(thread.id)) {
      this.parents.set(thread.id, { threadId: thread.parentThreadId });
    }
  }

  private recordItem(params: Readonly<Record<string, unknown>>, completed: boolean): void {
    const { item, threadId, turnId, startedAtMs } = readItemNotification(params);
    const turn = this.turns.get(turnKey(threadId, turnId));
    if (turn?.preview.record(item, completed, startedAtMs) === true) {
      this.changed();
    }
    if (!completed || item.type !== "subAgentActivity" || item.kind !== "started") { return; }
    if (turn) {
      this.setParent(item.agentThreadId, turn.info);
    } else if (this.parents.get(item.agentThreadId)?.turnId !== turnId) {
      this.parents.set(item.agentThreadId, { threadId, turnId });
    }
  }

  private setParent(threadId: string, parent: ActiveTurn): void {
    this.parents.set(threadId, { threadId: parent.threadId, turn: parent, turnId: parent.turnId });
    // A child turn notification can arrive before its parent thread or launch notification.
    for (const entry of this.turns.values()) {
      const child = entry.info;
      if (child.threadId === threadId && (child.parentTurnId !== parent.turnId || child.parentThreadId !== parent.threadId || child.requesterId !== parent.requesterId)) {
        entry.info = { ...child, ...delegateOrigin(parent) };
        rememberDelegate(entry.info);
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
      const preview = new TurnPreview(start?.structured ?? false, turn);
      this.turns.set(key, { info: { ...origin, threadId, turnId: turn.id }, preview });
      this.changed();
    }
  }

  private forThread(threadId: string): ActiveTurn | undefined {
    return this.turns.values().find(({ info }: DeepReadonly<TrackedTurn>) => info.threadId === threadId)?.info;
  }

  private parent(threadId: string, turn: Turn): ActiveTurn | undefined {
    const launch = this.parents.get(threadId);
    if (launch?.turn && launch.turnId === turn.rootTurnId) {
      return launch.turn;
    }
    if (launch) {
      const current = this.forThread(launch.threadId);
      const parent = current ?? launch.turn;
      if (parent) { return parent; }
    }
    return this.turns.values().find(({ info }: DeepReadonly<TrackedTurn>) =>
      info.turnId === turn.rootTurnId && info.threadId !== threadId)?.info;
  }

  private delegate(threadId: string, turn: Turn): TurnDetails {
    const parent = this.parent(threadId, turn);
    if (parent) {
      const origin = delegateOrigin(parent);
      rememberDelegate({ ...origin, threadId, turnId: turn.id });
      return origin;
    }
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
    for (const [key, { info }] of this.turns) {
      if (info.threadId === threadId) {
        this.turns.delete(key);
        this.changed();
      }
    }
  }
}

export { ActiveTurns, type TurnOrigin };
