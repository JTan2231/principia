import { AsyncLocalStorage } from "node:async_hooks";
import { writePrivateJson, writePrivateJsonOnce } from "#src/main/private-json";
import { originFile } from "#src/profile/locations";
import { readOr } from "./identity";
import type { ChatPage, ChatSummary } from "#src/shared/rpc";
import type { ActiveTurn, Origin } from "#src/shared/active-jobs";

interface Context {
  client: string;
  check: (project?: string | null, permissions?: string) => void;
}
export const requester = new AsyncLocalStorage<Context>();
let local: { root: string; deviceId: string; profileId: string } | undefined;
export function setOrigin(root: string, deviceId: string, profileId: string) {
  local = { root, deviceId, profileId };
}
export function currentOrigin(): Origin {
  if (!local) return {};
  return {
    deviceId: local.deviceId,
    profileId: local.profileId,
    requesterId: requester.getStore()?.client ?? local.deviceId,
  };
}
export async function requireOwner(thread?: string) {
  if (!local || !thread) return;
  const origin = await readOr<Origin>(originFile(local.root, "chat", thread), {});
  if (
    (origin.deviceId && origin.deviceId !== local.deviceId) ||
    (origin.profileId && origin.profileId !== local.profileId)
  ) {
    throw new Error("Open this chat on its original host and profile. Start a new chat to change devices.");
  }
}
export async function recordChat(thread: string, origin = currentOrigin()) {
  if (local) await writePrivateJsonOnce(originFile(local.root, "chat", thread), origin);
}
export async function readTurnOrigin(thread: string, turn: string) {
  if (!local) return {};
  return readOr<Origin>(originFile(local.root, "turn", thread, turn), {});
}
export async function recordTurn(thread: string, turn: string, origin: Origin) {
  if (local) await writePrivateJsonOnce(originFile(local.root, "turn", thread, turn), origin);
}
export async function describeChat<T extends ChatSummary>(chat: T) {
  if (!local) return chat;
  const origin = await readOr<Origin>(originFile(local.root, "chat", chat.id), {});
  return { ...chat, ...origin, profileId: origin.profileId ?? local.profileId };
}
export async function describePage(page: ChatPage) {
  const root = local?.root;
  if (!root) return page;
  const data = await Promise.all(
    page.data.map(async (turn) => {
      const fallback = turn.messages.find((m) => m.clientId)?.clientId;
      const origin =
        (await readOr<Origin | undefined>(originFile(root, "turn", page.chat.id, turn.id), undefined)) ??
        (fallback ? await readOr<Origin>(originFile(root, "message", page.chat.id, fallback), {}) : {});
      return { ...turn, ...origin };
    }),
  );
  return { ...page, chat: await describeChat(page.chat), data };
}

interface Receipt extends Origin {
  threadId: string;
  accepted?: boolean;
  turnId?: string;
}
export async function receipt(client: string, id: string) {
  if (local) return readOr<Receipt | undefined>(originFile(local.root, "delivery", client, id), undefined);
}
export async function preparing(thread: string, id: string | null | undefined, origin: Origin) {
  if (!local || !id) return;
  await writePrivateJsonOnce(originFile(local.root, "message", thread, id), origin);
  if (origin.requesterId)
    await writePrivateJsonOnce(originFile(local.root, "delivery", origin.requesterId, id), {
      ...origin,
      threadId: thread,
    });
}
async function finalize(thread: string, id: string | null | undefined, turnId: string, origin: Origin) {
  const { deviceId, profileId, requesterId } = origin;
  origin = { deviceId, profileId, requesterId };
  await recordTurn(thread, turnId, origin);
  if (local && id && origin.requesterId)
    await writePrivateJson(originFile(local.root, "delivery", origin.requesterId, id), {
      ...origin,
      threadId: thread,
      accepted: true,
      turnId,
    });
}
export async function accepted(...args: Parameters<typeof finalize>) {
  // A missing receipt can be recovered from the user message. Never retry an accepted dispatch here.
  try {
    await finalize(...args);
  } catch (error) {
    console.error("Could not record turn origin", error);
  }
}
export function rememberDelegate(turn: ActiveTurn) {
  const { deviceId, profileId, requesterId } = turn;
  if (turn.parentThreadId && deviceId && requesterId)
    void accepted(turn.threadId, undefined, turn.turnId, { deviceId, profileId, requesterId });
}
