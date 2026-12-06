import type { ActivityMessage, ChatPage, ChatSummary, ChatTurn, Generation, Message } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { RevisionControls } from "./ashtray-review";

const lastIndex = -1;

const generationStatus: Record<Generation["phase"], ChatTurn["status"]> = {
  completed: "completed",
  failed: "failed",
  interrupted: "interrupted",
  running: "inProgress",
  saving: "inProgress",
  sending: "inProgress",
  stopping: "inProgress",
  unknown: "failed",
};

const mergeSettledActivity = (existing: readonly Message[], live: readonly Message[]): readonly Message[]  => {
  const savedIds = new Set(existing.map(message => message.clientId ?? message.id));
const before = new Map<string, readonly ActivityMessage[]>();
  let pending: ActivityMessage[] = [];
  for (const message of live) {
    const id = message.clientId ?? message.id;
    if (savedIds.has(id)) {
      if ((pending.length > 0)) {before.set(id, pending);}
      pending = [];
    } else if (message.kind === "activity" && message.activity.status !== "running") {
      pending.push(message);
    }
  }
  if ((before.size === 0) && (pending.length === 0)) {return existing;}
  return [...existing.flatMap(message => [...before.get(message.clientId ?? message.id) ?? [], message]), ...pending];
};

type LateActivity = ReadonlyMap<string, ReadonlyMap<string, ActivityMessage>>;

const upsertLateActivity = (previous: LateActivity, turnId: string, message: ActivityMessage): LateActivity  => {
  const items = new Map([...previous.get(turnId) ?? [], [message.id, message]]);
  return new Map([...previous, [turnId, items]]);
};

const mergeTurns = (pages: readonly ChatPage[], generation: Generation | null, lateActivity: LateActivity): readonly ChatTurn[]  => {
  const turns = new Map<string, ChatTurn>();
  for (const page of pages.toReversed()) {
    for (const turn of page.data) {turns.set(turn.id, turn);}
  }

  if (generation && (hasText(generation.turnId) || (generation.messages.length > 0))) {
    let id = generation.turnId;
    if (!hasText(id)) {
      const clientId = generation.messages.find(message => message.kind === "user")?.clientId;
const saved = hasText(clientId) ? [...turns.values()].find(turn => turn.messages.some(message => message.clientId === clientId)) : undefined;
      id = saved?.id ?? "starting";
    }
    const status = generationStatus[generation.phase];
const existing = turns.get(id);
    if (!existing || existing.status === "inProgress") {
      const messages = new Map(existing?.messages.map(message => [message.clientId ?? message.id, message]));
      for (const message of generation.messages) {messages.set(message.clientId ?? message.id, message);}
      turns.set(id, { id, messages: [...messages.values()], status });
    } else {
      const messages = mergeSettledActivity(existing.messages, generation.messages);
      turns.set(id, { ...existing, messages });
    }
  }

  for (const [id, updates] of lateActivity) {
    const turn = turns.get(id);
    if (turn) {
    const messages = new Map(turn.messages.map(message => [message.id, message]));
    for (const [itemId, message] of updates) {messages.set(itemId, message);}
    turns.set(id, { ...turn, messages: [...messages.values()] });
    }
  }
  return [...turns.values()];
};

const runningActivity = (messages?: readonly Message[]) : string | undefined => {
  const current = messages?.findLast(message => message.kind === "activity" && message.activity.status === "running");
  if (current?.kind === "activity") { return `${current.activity.runningLabel}…`; }
return;
};

const revisionActivity = (review: RevisionControls) : string => {
  if (review.stopping) {return "Stopping revision…";}
  if (review.revision?.phase === "saving") {return "Saving revised draft…";}
  return runningActivity(review.revision?.activity) ?? "Revising draft…";
};

const currentActivity = ({ live, generating, ashtray, implementing, review }: {
  readonly live: Generation | null;
  readonly generating: boolean;
  readonly ashtray: boolean;
  readonly implementing: boolean;
  readonly review: RevisionControls;
}) : string | null => {
  if (review.revising) {return revisionActivity(review);}
  if (!generating) {return null;}
  if (live?.phase === "stopping") {return "Stopping…";}
  if (live?.phase === "saving") {return "Saving Ashtray draft…";}
  if (((live?.approvals?.length ?? 0) > 0)) {return "Waiting for approval…";}
  const activity = runningActivity(live?.messages);
  if (hasText(activity)) {return activity;}
  const latest = live?.messages.at(lastIndex);
  if (latest?.kind === "assistant") {if (latest.phase === "commentary") { return "Sharing an update…"; }
return "Writing a reply…";}
  if (implementing) {return "Implementing changes…";}
  if (ashtray) {return "Drafting changes…";}
  if (live?.phase === "running") { return "Working…"; }
return "Waiting for Codex…";
};

const displayName = (chat?: ChatSummary) : string => {
  const name = chat?.name?.trim();
  if (hasText(name)) {return name;}
  const preview = chat?.preview.trim();
  if (!hasText(preview)) { return "Untitled chat"; }
return preview;
};

export { currentActivity, displayName, mergeTurns, upsertLateActivity, type LateActivity };
