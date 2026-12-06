import type { ActivityMessage, AppState, ChatPage, ChatSummary, ChatTurn, Generation, Message } from "./snapshots";
import type { RevisionControls } from "./ashtray-review";
import { hasText } from "#src/shared/text";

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

const generationFor = (state: AppState, clientId?: string): Generation | undefined => {
  if (hasText(clientId) && Object.hasOwn(state.generations, clientId)) {
    return state.generations[clientId];
  }
  // oxlint-disable-next-line eslint/no-undefined -- Callers distinguish an absent own generation from inherited record properties.
  return undefined;
};

const orderedActivity = (existing: readonly Message[], live: readonly Message[]): {
  readonly before: ReadonlyMap<string, readonly ActivityMessage[]>; readonly trailing: readonly ActivityMessage[];
} => {
  const saved = new Set(existing.map(message => message.clientId ?? message.id));
  const before = new Map<string, readonly ActivityMessage[]>();
  let trailing: ActivityMessage[] = [];
  for (const message of live) {
    const id = message.clientId ?? message.id;
    if (saved.has(id) && trailing.length > 0) {
      before.set(id, trailing);
      trailing = [];
    } else if (!saved.has(id) && message.kind === "activity" && message.activity.status !== "running") { trailing.push(message); }
  }
  return { before, trailing };
};
const mergeSettledActivity = (existing: readonly Message[], live: readonly Message[]): readonly Message[] => {
  const { before, trailing } = orderedActivity(existing, live);
  if (before.size === 0 && trailing.length === 0) { return existing; }
  return [...existing.flatMap(message => [...before.get(message.clientId ?? message.id) ?? [], message]), ...trailing];
};
type LateActivity = Readonly<ReadonlyMap<string, Readonly<ReadonlyMap<string, ActivityMessage>>>>;

const upsertLateActivity = (previous: LateActivity, turnId: string, message: ActivityMessage): LateActivity => {
  const items = new Map([...previous.get(turnId) ?? [], [message.id, message]]);
  return new Map([...previous, [turnId, items]]);
};
const turnIdFor = (generation: Generation, turns: ReadonlyMap<string, ChatTurn>): string => {
  if (hasText(generation.turnId)) { return generation.turnId; }
  const clientId = generation.messages.find(message => message.kind === "user")?.clientId;
  if (hasText(clientId)) {
    const saved = [...turns.values()].find(turn => turn.messages.some(message => message.clientId === clientId));
    return saved?.id ?? "starting";
  }
  return "starting";
};
const generationTurn = (id: string, generation: Generation, existing?: ChatTurn): ChatTurn => {
  if (existing && existing.status !== "inProgress") {
    return { ...existing, messages: mergeSettledActivity(existing.messages, generation.messages) };
  }
  const messages = new Map(existing?.messages.map(message => [message.clientId ?? message.id, message]));
  for (const message of generation.messages) { messages.set(message.clientId ?? message.id, message); }
  return { id, messages: [...messages.values()], status: generationStatus[generation.phase] };
};
const updatedTurn = (turn: ChatTurn, updates: ReadonlyMap<string, ActivityMessage>): ChatTurn => {
  const messages = new Map(turn.messages.map(message => [message.id, message]));
  for (const [id, message] of updates) { messages.set(id, message); }
  return { ...turn, messages: [...messages.values()] };
};
const mergeTurns = (pages: readonly ChatPage[], generation: Generation | undefined, lateActivity: LateActivity): readonly ChatTurn[] => {
  const turns = new Map(pages.toReversed().flatMap(page => page.data.map(turn => [turn.id, turn] as const)));
  if (generation && (hasText(generation.turnId) || generation.messages.length > 0)) {
    const id = turnIdFor(generation, turns);
    turns.set(id, generationTurn(id, generation, turns.get(id)));
  }
  for (const [id, updates] of lateActivity) {
    const turn = turns.get(id);
    if (turn) { turns.set(id, updatedTurn(turn, updates)); }
  }
  return [...turns.values()];
};
const runningActivity = (messages?: readonly Message[]): string => {
  const current = messages?.findLast(message => message.kind === "activity" && message.activity.status === "running");
  if (current?.kind === "activity") { return `${current.activity.runningLabel}…`; }
  return "";
};

const revisionActivity = (review: RevisionControls): string => {
  if (review.stopping) { return "Stopping revision…"; }
  if (review.revision?.phase === "saving") { return "Saving revised draft…"; }
  return runningActivity(review.revision?.activity) || "Revising draft…";
};

const messageActivity = (live?: Generation): string => {
  const activity = runningActivity(live?.messages);
  if (hasText(activity)) { return activity; }
  const latest = live?.messages.at(lastIndex);
  if (latest?.kind === "assistant") {
    if (latest.phase === "commentary") { return "Sharing an update…"; }
    return "Writing a reply…";
  }
  return "";
};

const liveActivity = (live?: Generation): string => {
  if (live?.phase === "stopping") { return "Stopping…"; }
  if (live?.phase === "saving") { return "Saving Ashtray draft…"; }
  if (((live?.approvals?.length ?? 0) > 0)) { return "Waiting for approval…"; }
  return messageActivity(live);
};

const workLabel = (implementing: boolean, ashtray: boolean, running: boolean): string => {
  if (implementing) { return "Implementing changes…"; }
  if (ashtray) { return "Drafting changes…"; }
  if (running) { return "Working…"; }
  return "Waiting for Codex…";
};

const currentActivity = ({ live, generating, ashtray, implementing, review }: {
  readonly live?: Generation;
  readonly generating: boolean;
  readonly ashtray: boolean;
  readonly implementing: boolean;
  readonly review: RevisionControls;
}): string => {
  if (review.revising) { return revisionActivity(review); }
  if (!generating) { return ""; }
  const detail = liveActivity(live);
  if (detail !== "") { return detail; }
  return workLabel(implementing, ashtray, live?.phase === "running");
};

const displayName = (chat?: ChatSummary): string => {
  const name = chat?.name?.trim();
  if (hasText(name)) { return name; }
  const preview = chat?.preview.trim();
  if (!hasText(preview)) { return "Untitled chat"; }
  return preview;
};

export { currentActivity, displayName, generationFor, mergeTurns, upsertLateActivity, type LateActivity };
