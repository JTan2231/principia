import type { deviceEvents } from "./events";
import { chatActions, draftActions, sessionActions } from "#src/main/chat-rpc";
import type { RpcHost } from "#src/main/rpc-host";
import { text, maxIdentifierLength, validatePermissions } from "#src/main/rpc-validation";
import { isJsonObject } from "#src/main/private-json";
import { validProfile, validSignature, type Credentials } from "./identity";
import { readTurnOrigin, receipt, requester } from "./origins";
import { endpoint, keyOf, levels, type Policy, type Identity, type Snapshot } from "./types";
import type { AppRequests, Generation } from "#src/shared/rpc";

export interface Host {
  rpc: RpcHost;
  workspace: string;
  events: ReturnType<typeof deviceEvents>;
}
const denied = () => {
  throw new Error("Access denied by host policy.");
};
function allowed(policy: Policy, project?: string | null) {
  return policy.projects.includes(project ?? "");
}
function limit(policy: Policy, permissions: unknown) {
  validatePermissions(permissions);
  if (permissions && levels.indexOf(permissions as Policy["maximum"]) > levels.indexOf(policy.maximum)) denied();
}
async function snapshot(host: Host, policy: Policy): Promise<Snapshot> {
  const state = host.rpc.state();
  const revision = host.events.revision();
  const recent = host.events.recent();
  const service = host.rpc.codex();
  const turns = service.activeJobs().turns;
  const threads = new Set([
    ...recent.map((a) => a.event.threadId),
    ...turns.map((t) => t.chatId),
    ...Object.values(state.generations).map((g) => g.threadId),
    ...Object.keys(state.ashtrayRevisions ?? {}),
  ]);
  const visible = new Set<string>();
  const queue = Array.from(threads);
  async function checkThreads() {
    while (queue.length) {
      const threadId = queue.shift();
      if (!threadId) continue;
      try {
        const chat = await service.readChatSummary({ threadId });
        if (allowed(policy, chat.projectId)) visible.add(threadId);
      } catch {
        /* An unfinished or removed thread has no verified project. */
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, checkThreads));
  const generations: Record<string, Generation> = {};
  for (const [key, generation] of Object.entries(state.generations)) {
    if (!generation.threadId || !visible.has(generation.threadId)) continue;
    generations[key] =
      generation.requesterId === policy.client && policy.maximum !== "read-only"
        ? generation
        : { ...generation, approvals: [] };
  }
  const ashtrayRevisions = Object.fromEntries(
    Object.entries(state.ashtrayRevisions ?? {}).filter(([id]) => visible.has(id)),
  );
  return {
    state: { connection: state.connection, account: state.account, error: null, generations, ashtrayRevisions },
    activity: await Promise.all(
      recent
        .filter((a) => visible.has(a.event.threadId))
        .map(async (update) => {
          const { event } = update;
          const origin = await readTurnOrigin(event.threadId, event.turnId);
          return { ...update, event: { ...event, ...origin } };
        }),
    ),
    turns: turns.filter((t) => t.chatId && visible.has(t.chatId)),
    revision,
    maximum: policy.maximum,
    projects: (await service.listProjects()).filter((p) => allowed(policy, p.id)),
    workspace: allowed(policy) ? host.workspace : undefined,
  };
}
type Params<K extends keyof AppRequests> = AppRequests[K]["params"];
async function dispatch(host: Host, policy: Policy, method: string, input: unknown) {
  const rpc = host.rpc;
  const chats = chatActions(rpc);
  const drafts = draftActions(rpc);
  const session = sessionActions(rpc);
  if (method === "snapshot") return snapshot(host, policy);
  if (method === "listModels") return rpc.codex().listModels();
  if (!isJsonObject(input)) return denied();
  const requireChat = async (threadId: unknown) => {
    text(threadId, "thread", maxIdentifierLength);
    const chat = await chats.readChatSummary({ threadId });
    if (!allowed(policy, chat.projectId)) denied();
    return chat;
  };
  if (method === "listChats") {
    const page = await chats.listChats(input);
    return { ...page, data: page.data.filter((c) => allowed(policy, c.projectId)) };
  }
  if (method === "respondToApproval") {
    const current = Object.values(rpc.state().generations).find(
      (g) => g.requesterId === policy.client && g.approvals?.some((a) => a.id === input.id),
    );
    if (!current || policy.maximum === "read-only") return denied();
    await requireChat(current.threadId);
    return session.respondToApproval(input as Params<"respondToApproval">);
  }
  if (method === "send" || method === "delivery") {
    const id = input.clientId;
    text(id, "message ID", maxIdentifierLength);
    if (!/^[\w-]{12,128}$/u.test(id)) return denied();
    const saved = await receipt(policy.client, id);
    if (saved) {
      await requireChat(saved.threadId);
      if (saved.accepted) return { threadId: saved.threadId };
      if (await rpc.codex().recordedMessage(saved.threadId, id)) return { threadId: saved.threadId };
      throw new Error("Delivery uncertain. Review chat history before sending again.");
    }
    if (method === "delivery") return null;
    const params = input as Params<"send">;
    if (params.images && (!Array.isArray(params.images) || params.images.length))
      throw new Error("Attach files on the host.");
    if (params.threadId !== undefined) await requireChat(params.threadId);
    else if (params.draftDiscussion) await requireChat(params.draftDiscussion.threadId);
    else if (!allowed(policy, params.projectId)) denied();
    limit(policy, params.permissions);
    return session.send(params);
  }
  const chat = await requireChat(input.threadId);
  const threadId = chat.id;
  switch (method) {
    case "readChat":
      return chats.readChat({ threadId, cursor: input.cursor as string | undefined });
    case "readChatSummary":
      return chat;
    case "listDraftDiscussions": {
      const items = await chats.listDraftDiscussions({ threadId });
      const visible = await Promise.all(
        items.map(async (item) => {
          try {
            await requireChat(item.threadId);
            return item;
          } catch {
            return;
          }
        }),
      );
      return visible.filter(Boolean);
    }
    case "readDraftTabStatus":
      return drafts.readDraftTabStatus({ threadId });
    case "branchChat":
      return chats.branchChat(input as Params<"branchChat">);
    case "stop": {
      if (
        !Object.values(rpc.state().generations).some(
          (g) => g.threadId === threadId && g.requesterId === policy.client,
        )
      )
        return denied();
      return chats.stop({ threadId });
    }
    case "approveAshtrayDraft":
      if (!input.permissions || input.ciScope !== undefined) return denied();
      limit(policy, input.permissions);
      return drafts.approveAshtrayDraft(input as Params<"approveAshtrayDraft">);
    case "reviseAshtrayDraft":
      return drafts.reviseAshtrayDraft(input as Params<"reviseAshtrayDraft">);
    case "stopAshtrayRevision":
      return drafts.stopAshtrayRevision({ threadId });
    case "retryAshtrayRevisionSave":
      return drafts.retryAshtrayRevisionSave({ threadId });
    case "retryAshtraySave":
      return drafts.retryAshtraySave({ threadId });
    default:
      throw new Error("Use the host desktop for this action.");
  }
}

export function listen(
  host: Host,
  credentials: Credentials,
  grant: (id: string) => Policy | undefined,
  contact: (identity: Identity, node: string) => void,
) {
  const session = crypto.randomUUID();
  const seen = new Map<string, number>();
  const windowMs = 60000;
  const { local } = credentials;
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    development: false,
    maxRequestBodySize: 1024 * 1024,
    idleTimeout: 60,
    async fetch(req) {
      const url = new URL(req.url);
      const reject = () => new Response(null, { status: 403 });
      if (url.pathname !== endpoint || req.headers.has("origin")) return reject();
      if (req.method === "GET") {
        const nonce = url.searchParams.get("nonce");
        if (!nonce || !/^[a-f0-9-]{36}$/u.test(nonce)) return reject();
        return Response.json({
          device: local,
          session,
          signature: credentials.signature(nonce + session + JSON.stringify(local)),
        });
      }
      if (req.method !== "POST" || req.headers.get("content-type") !== "application/json") return reject();
      try {
        const { data, signature } = (await req.json()) as { data: string; signature: string };
        const {
          client,
          time,
          nonce,
          target,
          method,
          params,
          identity,
          node,
          session: requested,
        } = JSON.parse(data);
        const policy = grant(client);
        const now = Date.now();
        for (const [key, expiry] of seen) if (expiry < now) seen.delete(key);
        if (
          !policy ||
          requested !== session ||
          !Number.isFinite(time) ||
          Math.abs(time - now) > windowMs ||
          target !== keyOf(local) ||
          typeof nonce !== "string" ||
          nonce.length !== 36 ||
          seen.has(nonce) ||
          !validSignature(client, data, signature)
        )
          return reject();
        seen.set(nonce, time + windowMs);
        const reply = (value: unknown) => {
          const body = JSON.stringify(value);
          return new Response(body, {
            headers: {
              "Content-Type": "application/json",
              "X-Principia-Signature": credentials.signature(nonce + body),
            },
          });
        };
        if (
          method === "snapshot" &&
          identity?.id === client &&
          validProfile(identity.profile) &&
          typeof identity.name === "string" &&
          typeof identity.os === "string" &&
          typeof node === "string"
        ) {
          contact(
            {
              id: client,
              profile: identity.profile,
              name: identity.name.slice(0, 80),
              os: identity.os.slice(0, 32),
              version: local.version,
              capabilities: ["client"],
            },
            node,
          );
        }
        const check = (project?: string | null, permissions?: string) => {
          if (grant(client) !== policy || !allowed(policy, project)) denied();
          limit(policy, permissions);
        };
        try {
          const value = await requester.run({ client, check }, () => dispatch(host, policy, method, params));
          if (grant(client) !== policy) return reject();
          return reply({ value });
        } catch (error) {
          return reply({ error: error instanceof Error ? error.message : "Host request failed." });
        }
      } catch {
        return reject();
      }
    },
  });
}
