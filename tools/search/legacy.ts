import { open, realpath } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { Readable, compose } from "node:stream";
import { createZstdDecompress } from "node:zlib";
import { itemRecord, list, object, strings } from "./codex-items";
import type { Fields, SearchThread } from "./codex-items";
import type { SearchRecord } from "./search";

const rolloutDirectories = new Set(["sessions", "archived_sessions"]);
const starts = new Set(["task_started", "turn_started"]);
const ends = new Set(["task_complete", "turn_complete", "turn_completed", "turn_aborted"]);
const blockSize = 64 * 1024;
const messageTypes = new Set(["usermessage", "agentmessage", "reasoning"]);
const compressedSuffix = ".zst";

interface TurnRange {
  readonly id?: string;
  readonly start: number;
  readonly completedTypes: Set<string>;
  readonly completedIds: Set<string>;
  readonly explicit: boolean;
  end: number;
  firstQuestion: boolean;
  implementation: boolean;
  olderUserMessage: boolean;
}

interface RolloutEvent {
  readonly line: number;
  readonly payload: Fields;
  readonly timestamp?: string;
}

const profileRollout = async (profile: string, recordedPath: string): Promise<string> => {
  const parts = recordedPath.split(sep);
  const index = parts.findLastIndex(directory => rolloutDirectories.has(directory));
  if (index < 0 || !/\.jsonl(?:\.zst)?$/u.test(recordedPath)) {
    throw new Error(`Invalid Codex rollout path in the selected profile: ${recordedPath}`);
  }
  const home = await realpath(join(profile, "codex"));
  const path = join(home, ...parts.slice(index));
  const alternate = path.endsWith(compressedSuffix) ? path.slice(0, -compressedSuffix.length) : path + compressedSuffix;
  for (const candidate of [path, alternate]) {
    try {
      const file = await realpath(candidate);
      if (!rolloutDirectories.has(relative(home, file).split(sep)[0]) || !/\.jsonl(?:\.zst)?$/u.test(file)) {
        throw new Error(`Invalid Codex rollout path in the selected profile: ${candidate}`);
      }
      return file;
    } catch (error) {
      if (object(error).code !== "ENOENT") {
        throw error;
      }
    }
  }
  throw new Error(`Missing Codex rollout at ${path}.`);
};

async function* fileChunks(file: FileHandle, size: number): AsyncGenerator<Uint8Array> {
  let offset = 0;
  while (offset < size) {
    const buffer = new Uint8Array(blockSize);
    const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
    if (bytesRead === 0) {
      throw new Error("Codex truncated the rollout during search. Retry the search.");
    }
    offset += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
}

async function* rolloutLines(file: FileHandle, size: number, path: string): AsyncGenerator<readonly [string, boolean]> {
  const decoder = new TextDecoder();
  const input = fileChunks(file, size);
  const chunks = path.endsWith(compressedSuffix) ? compose(Readable.from(input), createZstdDecompress()) : input;
  let remainder = "";
  for await (const chunk of chunks) {
    const lines = (remainder + decoder.decode(chunk as Uint8Array, { stream: true })).split("\n");
    remainder = lines.pop() ?? "";
    for (const line of lines) {
      yield [line, true];
    }
  }
  remainder += decoder.decode();
  if (remainder.length > 0) {
    yield [remainder, false];
  }
}

const olderItem = (event: Fields): Fields => {
  switch (event.type) {
    case "user_message":
      return { type: "userMessage", content: [{ type: "text", text: event.message }], clientId: event.client_id ?? event.client_user_message_id };
    case "agent_message":
      return { type: "agentMessage", text: event.message, phase: event.phase, moderation: event.moderation };
    case "agent_reasoning":
      return { type: "reasoning", summary: [event.text] };
    case "exec_command_end":
      return { type: "commandExecution", command: strings(event.command, ...list(event.command)).join(" "), cwd: event.cwd };
    case "patch_apply_end":
      return { type: "fileChange", changes: event.changes };
    case "mcp_tool_call_end":
      return { type: "mcpToolCall", ...object(event.invocation) };
    case "web_search_end":
      return { type: "webSearch", query: event.query, action: event.action };
    case "sub_agent_activity":
      return { ...event, id: event.event_id, type: "subAgentActivity" };
    case "plan_update":
      return { type: "plan", text: strings(event.explanation, ...list(event.plan).map(step => object(step).step)).join("\n") };
    default:
      return {};
  }
};

const rollBack = (turns: TurnRange[], count: unknown): void => {
  if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) {
    turns.length = Math.max(0, turns.length - count);
  }
};

const parseLine = (line: string, complete: boolean, path: string, number: number): Fields => {
  if (line.trim().length === 0) {
    return {};
  }
  try {
    return object(JSON.parse(line));
  } catch (cause) {
    // The App Server may be appending the last record during the search.
    if (!complete && cause instanceof SyntaxError) {
      return {};
    }
    throw new Error(`Invalid Codex rollout at ${path} on line ${number}.`, { cause });
  }
};

async function* events(file: FileHandle, size: number, path: string): AsyncGenerator<RolloutEvent> {
  let number = 0;
  for await (const [line, complete] of rolloutLines(file, size, path)) {
    number += 1;
    const envelope = parseLine(line, complete, path, number);
    if (envelope.type === "event_msg") {
      const timestamp = typeof envelope.timestamp === "string" ? envelope.timestamp : undefined;
      yield { line: number, payload: object(envelope.payload), timestamp };
    }
  }
}

const startTurn = (line: number, id: string | undefined, explicit: boolean): TurnRange => ({
  start: line,
  end: line,
  id,
  explicit,
  completedTypes: new Set(),
  completedIds: new Set(),
  firstQuestion: false,
  implementation: false,
  olderUserMessage: false,
});

const recordedItemId = (item: Fields, event: Fields): string | undefined =>
  strings(item.id, event.item_id, event.call_id, event.event_id)[0];

const identity = (type: string, id: string): string => `${type}/${id}`;

const survivingTurns = async (file: FileHandle, size: number, path: string, thread: SearchThread): Promise<readonly TurnRange[]> => {
  const turns: TurnRange[] = [];
  let turn: TurnRange | undefined;
  for await (const { line, payload } of events(file, size, path)) {
    const { type } = payload;
    if (type === "thread_rolled_back") {
      rollBack(turns, payload.num_turns);
      turn = undefined;
      continue;
    }
    if (typeof type !== "string") {
      continue;
    }
    if (ends.has(type)) {
      turn = undefined;
      continue;
    }
    const id = strings(payload.turn_id)[0];
    if (starts.has(type)) {
      if (!turn || turn.id !== id || !turn.explicit) {
        turn = startTurn(line, id, true);
        turns.push(turn);
      }
      continue;
    }
    const completed = type === "item_completed";
    const item = completed ? object(payload.item) : olderItem(payload);
    if (typeof item.type !== "string") {
      continue;
    }
    const beginsImplicitTurn = !turn?.explicit && turn?.olderUserMessage && type === "user_message";
    if (!turn || (id && turn.id !== id) || beginsImplicitTurn) {
      turn = startTurn(line, id, false);
      turns.push(turn);
    }
    turn.end = line;
    if (completed) {
      const itemType = item.type.toLowerCase();
      const itemId = recordedItemId(item, payload);
      if (messageTypes.has(itemType)) {
        turn.completedTypes.add(itemType);
      } else if (itemId) {
        turn.completedIds.add(identity(itemType, itemId));
      }
    }
    turn.olderUserMessage ||= type === "user_message";
    const clientId = item.clientId ?? item.client_id;
    if (typeof clientId === "string") {
      turn.firstQuestion ||= clientId === thread.firstClientId;
      turn.implementation ||= thread.implementationClientIds?.has(clientId) === true;
    }
  }
  if (!thread.forkedDiscussion) {
    return turns;
  }
  const first = turns.findIndex(turn => turn.firstQuestion || (turn.id !== undefined && turn.id === thread.firstTurnId));
  return first >= 0 ? turns.slice(first) : [];
};

const readSurvivingTurns = async (
  file: FileHandle,
  size: number,
  path: string,
  thread: SearchThread,
  updatedAt: number,
  turns: readonly TurnRange[],
  offer: (record: SearchRecord) => void,
): Promise<void> => {
  let index = 0;
  for await (const { line, payload, timestamp } of events(file, size, path)) {
    while (index < turns.length && turns[index].end < line) {
      index += 1;
    }
    const turn = turns[index];
    if (!turn) {
      return;
    }
    if (line < turn.start) {
      continue;
    }
    const completed = payload.type === "item_completed";
    const item = completed ? object(payload.item) : olderItem(payload);
    if (typeof item.type !== "string") {
      continue;
    }
    const itemType = item.type.toLowerCase();
    const itemId = recordedItemId(item, payload);
    if (!completed && (turn.completedTypes.has(itemType) || (itemId && turn.completedIds.has(identity(itemType, itemId))))) {
      continue;
    }
    const eventTime = payload.occurred_at_ms ?? payload.completed_at_ms;
    const time = typeof eventTime === "number" && eventTime > 0 ? eventTime : timestamp ? Date.parse(timestamp) : updatedAt;
    const record = itemRecord(item, thread, {
      itemId: itemId ?? `line-${line}`,
      path,
      timestamp: Number.isFinite(time) ? time : updatedAt,
      turnId: turn.id,
    }, turn.implementation);
    if (record) {
      offer(record);
    }
  }
};

export const searchLegacy = async (
  profile: string,
  rolloutPath: string,
  thread: SearchThread,
  timestamp: number,
  offer: (record: SearchRecord) => void,
): Promise<void> => {
  const path = await profileRollout(profile, rolloutPath);
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile()) {
      throw new Error(`Expected a Codex rollout file at ${path}.`);
    }
    if (info.size > 0) {
      const turns = await survivingTurns(file, info.size, path, thread);
      if (turns.length > 0) {
        await readSurvivingTurns(file, info.size, path, thread, timestamp, turns, offer);
      }
    }
  } finally {
    await file.close();
  }
};
