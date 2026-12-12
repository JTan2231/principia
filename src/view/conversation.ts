import type { ActivityMessage, AppState, ChatPage, ChatSummary, ChatTurn, Generation, Message } from "./snapshots";
import type { ChatType } from "#src/shared/rpc";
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
  return { id, messages: [...messages.values()], requesterId: generation.requesterId ?? existing?.requesterId, status: generationStatus[generation.phase] };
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
interface ActivityFeedback {
  readonly label: string;
  readonly grouped?: boolean;
}

const isGroupedActivity = (message: ActivityMessage): boolean => message.activity.commentary !== true;

type GroupedMessages = [ActivityMessage, ...ActivityMessage[]];

interface ActivityGroupEntry {
  readonly id: string;
  readonly kind: "activityGroup";
  readonly messages: Readonly<GroupedMessages>;
}

const groupActivity = <Item extends Message>(messages: readonly Item[]): readonly (Item | ActivityGroupEntry)[] => {
  const entries: (Item | (ActivityGroupEntry & { readonly messages: GroupedMessages }))[] = [];
  for (const message of messages) {
    if (message.kind === "activity" && isGroupedActivity(message)) {
      const previous = entries.at(lastIndex);
      if (previous?.kind === "activityGroup") {
        previous.messages.push(message);
      } else {
        entries.push({ id: message.id, kind: "activityGroup", messages: [message] });
      }
    } else {
      entries.push(message);
    }
  }
  return entries;
};

const runningActivity = (messages?: readonly Message[]): ActivityMessage | false => {
  const current = messages?.findLast(message => message.kind === "activity" && message.activity.status === "running");
  if (current?.kind === "activity") { return current; }
  return false;
};

const runningFeedback = (message: ActivityMessage, grouped: boolean): ActivityFeedback => ({
  grouped, label: `${message.activity.runningLabel}…`,
});

const revisionActivity = (review: RevisionControls, showRevision: boolean): ActivityFeedback => {
  if (review.stopping) { return { label: "Stopping revision…" }; }
  if (review.revision?.phase === "saving") { return { label: "Saving revised draft…" }; }
  const current = runningActivity(review.revision?.activity);
  if (current !== false) { return runningFeedback(current, showRevision && isGroupedActivity(current)); }
  return { label: "Revising draft…" };
};

const hasGroupedActivity = (turns: readonly ChatTurn[], id: string, turnId?: string | null): boolean =>
  turns.some(turn => (!hasText(turnId) || turn.id === turnId) && turn.messages.some(message =>
    message.id === id && message.kind === "activity" && message.activity.status === "running" && isGroupedActivity(message)));

const messageActivity = (turns: readonly ChatTurn[], live?: Generation): ActivityFeedback | false => {
  const current = runningActivity(live?.messages);
  if (current !== false) {
    return runningFeedback(current, hasGroupedActivity(turns, current.id, live?.turnId));
  }
  const latest = live?.messages.at(lastIndex);
  if (latest?.kind === "assistant") {
    if (latest.phase === "commentary") { return { label: "Sharing an update…" }; }
    return { label: "Writing a reply…" };
  }
  return false;
};

const liveActivity = (turns: readonly ChatTurn[], chatType: ChatType, live?: Generation): ActivityFeedback | false => {
  if (live?.phase === "stopping") { return { label: "Stopping…" }; }
  if (live?.phase === "saving") {
    if (chatType === "ashtray-observation") { return { label: "Saving Ashtray observation…" }; }
    return { label: "Saving Ashtray draft…" };
  }
  if (((live?.approvals?.length ?? 0) > 0)) { return { label: "Waiting for approval…" }; }
  return messageActivity(turns, live);
};

const workLabel = (implementing: boolean, chatType: ChatType, running: boolean): string => {
  if (implementing) { return "Implementing changes…"; }
  if (chatType === "ashtray") { return "Drafting changes…"; }
  if (chatType === "ashtray-observation") { return "Recording observations…"; }
  if (running) { return "Working…"; }
  return "Waiting for Codex…";
};

const currentActivity = ({ live, generating, chatType, implementing, review, turns }: {
  readonly live?: Generation;
  readonly generating: boolean;
  readonly chatType: ChatType;
  readonly implementing: boolean;
  readonly review: RevisionControls;
  readonly turns: readonly ChatTurn[];
}): ActivityFeedback => {
  if (review.revising) { return revisionActivity(review, implementing); }
  if (!generating) { return { label: "" }; }
  const detail = liveActivity(turns, chatType, live);
  if (detail !== false) { return detail; }
  return { label: workLabel(implementing, chatType, live?.phase === "running") };
};

const displayName = (chat?: ChatSummary, fallback = "Untitled chat"): string => {
  const name = chat?.name?.trim();
  if (hasText(name)) { return name; }
  if (hasText(chat?.recordName)) { return chat.recordName; }
  const preview = chat?.preview.trim();
  if (!hasText(preview)) { return fallback; }
  return preview;
};

export { type ActivityGroupEntry, currentActivity, displayName, generationFor, groupActivity, mergeTurns, upsertLateActivity, type LateActivity };
