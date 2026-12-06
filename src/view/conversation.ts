import type { ActivityMessage, AppState, ChatPage, ChatSummary, ChatTurn, Generation, Message } from "../shared/rpc";
import type { RevisionControls } from "./ashtray-review";

const generationStatus: Record<Generation["phase"], ChatTurn["status"]> = {
  completed: "completed",
  interrupted: "interrupted",
  failed: "failed",
  unknown: "failed",
  sending: "inProgress",
  running: "inProgress",
  stopping: "inProgress",
  saving: "inProgress",
};

export function generationFor(state: AppState, clientId: string) {
  return Object.hasOwn(state.generations, clientId) ? state.generations[clientId] : undefined;
}

function mergeSettledActivity(existing: Message[], live: Message[]): Message[] {
  const savedIds = new Set(existing.map(message => message.clientId ?? message.id));
  const before = new Map<string, ActivityMessage[]>();
  let pending: ActivityMessage[] = [];
  for (const message of live) {
    const id = message.clientId ?? message.id;
    if (savedIds.has(id)) {
      if (pending.length > 0) before.set(id, pending);
      pending = [];
    } else if (message.kind === "activity" && message.activity.status !== "running") {
      pending.push(message);
    }
  }
  if (before.size === 0 && pending.length === 0) return existing;
  return [...existing.flatMap(message => [...before.get(message.clientId ?? message.id) ?? [], message]), ...pending];
}

export type LateActivity = Map<string, Map<string, ActivityMessage>>;

export function upsertLateActivity(previous: LateActivity, turnId: string, message: ActivityMessage): LateActivity {
  const items = new Map([...previous.get(turnId) ?? [], [message.id, message]]);
  return new Map([...previous, [turnId, items]]);
}

export function mergeTurns(pages: ChatPage[], generation: Generation | null, lateActivity: LateActivity): ChatTurn[] {
  const turns = new Map<string, ChatTurn>();
  for (const page of pages.toReversed()) {
    for (const turn of page.data) turns.set(turn.id, turn);
  }

  if (generation && (generation.turnId || generation.messages.length > 0)) {
    let id = generation.turnId;
    if (!id) {
      const clientId = generation.messages.find(message => message.kind === "user")?.clientId;
      const saved = clientId ? [...turns.values()].find(turn => turn.messages.some(message => message.clientId === clientId)) : undefined;
      id = saved?.id ?? "starting";
    }
    const status = generationStatus[generation.phase];
    const existing = turns.get(id);
    if (!existing || existing.status === "inProgress") {
      const messages = new Map(existing?.messages.map(message => [message.clientId ?? message.id, message]));
      for (const message of generation.messages) messages.set(message.clientId ?? message.id, message);
      turns.set(id, { id, messages: [...messages.values()], status });
    } else {
      const messages = mergeSettledActivity(existing.messages, generation.messages);
      turns.set(id, { ...existing, messages });
    }
  }

  for (const [id, updates] of lateActivity) {
    const turn = turns.get(id);
    if (!turn) continue;
    const messages = new Map(turn.messages.map(message => [message.id, message]));
    for (const [itemId, message] of updates) messages.set(itemId, message);
    turns.set(id, { ...turn, messages: [...messages.values()] });
  }
  return [...turns.values()];
}

function runningActivity(messages?: Message[]) {
  const current = messages?.findLast(message => message.kind === "activity" && message.activity.status === "running");
  return current?.kind === "activity" ? `${current.activity.runningLabel}…` : undefined;
}

function revisionActivity(review: RevisionControls) {
  if (review.stopping) return "Stopping revision…";
  if (review.revision?.phase === "saving") return "Saving revised draft…";
  return runningActivity(review.revision?.activity) ?? "Revising draft…";
}

export function currentActivity({ live, generating, ashtray, implementing, review }: {
  live: Generation | null;
  generating: boolean;
  ashtray: boolean;
  implementing: boolean;
  review: RevisionControls;
}) {
  if (review.revising) return revisionActivity(review);
  if (!generating) return null;
  if (live?.phase === "stopping") return "Stopping…";
  if (live?.phase === "saving") return "Saving Ashtray draft…";
  if ((live?.approvals?.length ?? 0) > 0) return "Waiting for approval…";
  const activity = runningActivity(live?.messages);
  if (activity) return activity;
  const latest = live?.messages.at(-1);
  if (latest?.kind === "assistant") return latest.phase === "commentary" ? "Sharing an update…" : "Writing a reply…";
  if (implementing) return "Implementing changes…";
  if (ashtray) return "Drafting changes…";
  return live?.phase === "running" ? "Working…" : "Waiting for Codex…";
}

export function displayName(chat?: ChatSummary) {
  const name = chat?.name?.trim();
  if (name) return name;
  const preview = chat?.preview.trim();
  return preview === undefined || preview === "" ? "Untitled chat" : preview;
}
