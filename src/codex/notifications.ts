import type { ItemStartedNotification } from "./generated/v2/ItemStartedNotification";
import type { TurnStartedNotification } from "./generated/v2/TurnStartedNotification";
import { isObject } from "./rpc-requests";

type ItemNotification = Omit<ItemStartedNotification, "startedAtMs"> & { readonly startedAtMs?: number };

const readTurnNotification = (params: Readonly<Record<string, unknown>>): TurnStartedNotification => {
  const { threadId, turn } = params;
  if (typeof threadId !== "string" || !isObject(turn) || typeof turn.id !== "string" || !Array.isArray(turn.items)) {
    throw new Error("Codex returned an invalid turn notification.");
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The pinned server selects the turn schema by notification method.
  return { threadId, turn: turn as TurnStartedNotification["turn"] };
};

const readItemNotification = (params: Readonly<Record<string, unknown>>): ItemNotification => {
  const { threadId, turnId, item, startedAtMs } = params;
  if (
    typeof threadId !== "string" ||
    typeof turnId !== "string" ||
    !isObject(item) ||
    typeof item.type !== "string" ||
    typeof item.id !== "string"
  ) {
    throw new Error("Codex returned an invalid item notification.");
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The pinned server selects the nested payload by item type.
  return { item: item as ItemNotification["item"], threadId, turnId, ...(typeof startedAtMs === "number" && { startedAtMs }) };
};

export { type ItemNotification, readItemNotification, readTurnNotification };
