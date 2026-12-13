import { chatLinkUrl } from "#src/shared/chat-link";
import type {
  Message,
  AppBridge,
  AppEventListener,
  AppRequests,
  AppState,
  ChatPage,
  ChatSummary,
  Generation,
  Page,
  ProjectFolder,
} from "#src/shared/rpc";
import { keyOf, type Action, type Channel, type Roster, type Snapshot } from "./types";

// Native identifiers stay opaque on the wire. Only the client combines namespaces.
export const scope = (target: string, id: string) => (target ? "@" + target + "/" + id : id);
export const targetOf = (id?: string | null) => (id?.startsWith("@") ? id.slice(1, id.indexOf("/")) : "");
const native = (id: string) => id.slice(id.indexOf("/") + 1);
function summary(target: string, chat: ChatSummary): ChatSummary {
  return { ...chat, id: scope(target, chat.id), projectId: scope(target, chat.projectId ?? "") };
}
function projectList(target: string, info: Snapshot) {
  const projects = info.projects.map((project) => ({ ...project, id: scope(target, project.id) }));
  if (info.workspace) projects.unshift({ id: scope(target, ""), name: "Profile workspace", path: info.workspace });
  return projects;
}
// Never let remote attachment identifiers resolve to files in a local desktop profile.
function remoteMessage(message: Message): Message {
  if (!message.images?.length) return message;
  return {
    ...message,
    images: [],
    text: [message.text, "[Open attachments on the host]"].filter(Boolean).join("\n"),
  };
}
function generation(target: string, source: Generation): Generation {
  return {
    ...source,
    messages: source.messages.map(remoteMessage),
    threadId: source.threadId && scope(target, source.threadId),
    chat: source.chat && summary(target, source.chat),
    approvals: source.approvals?.map((item) => ({ ...item, id: scope(target, item.id) })),
  };
}
type RequestParams = {
  images?: readonly unknown[];
  threadId?: string;
  projectId?: string;
  draftDiscussion?: { threadId: string };
  id?: string;
  clientId?: string;
};
interface LiveHost {
  snapshot: Snapshot;
  stale: boolean;
}
export interface DeviceState {
  roster?: Roster;
  hosts: ReadonlyMap<string, LiveHost>;
  error?: string;
}
export class Network {
  readonly bridge: AppBridge;
  private state: DeviceState = { hosts: new Map() };
  private listeners = new Set<AppEventListener>();
  private changes = new Set<() => void>();
  private localState?: AppState;
  private pages = new Map<string, Page<ChatSummary>>();
  private ownIds = new Map<string, string>();
  private busy = false;
  private scanning = false;
  private lastScan = 0;
  private version = 0;
  readonly get = () => this.state;
  readonly subscribe = (fn: () => void) => {
    this.changes.add(fn);
    return () => {
      this.changes.delete(fn);
    };
  };
  private publish(next: DeviceState) {
    this.state = next;
    for (const fn of this.changes) fn();
  }
  private emit(event: Parameters<AppEventListener>[0]) {
    for (const listener of this.listeners) listener(event);
  }
  get account() {
    return this.localState;
  }
  get localReady() {
    return this.localState?.connection === "ready" && this.localState.account === "signedIn";
  }
  private combined(): AppState {
    const local = this.localState ?? { connection: "offline", account: "unknown", generations: {}, error: null };
    const generations = { ...local.generations };
    const ashtrayRevisions = { ...local.ashtrayRevisions };
    for (const [target, { snapshot }] of this.state.hosts) {
      for (const [id, item] of Object.entries(snapshot.state.generations)) {
        const key = this.ownIds.get(id) === target ? id : scope(target, id);
        generations[key] = generation(
          target,
          this.state.hosts.get(target)?.stale ? { ...item, approvals: [] } : item,
        );
      }
      for (const [id, value] of Object.entries(snapshot.state.ashtrayRevisions ?? {}))
        ashtrayRevisions[scope(target, id)] = value;
    }
    const available = Array.from(this.state.hosts.values()).some(
      (h) => !h.stale && h.snapshot.state.account === "signedIn",
    );
    return {
      ...local,
      ...(available && { connection: "ready", account: "signedIn", error: null }),
      generations,
      ashtrayRevisions,
    };
  }
  constructor(
    readonly channel: Channel,
    readonly local?: AppBridge,
  ) {
    const overrides: Partial<AppBridge> = {
      subscribe: (fn) => {
        this.listeners.add(fn);
        return () => {
          this.listeners.delete(fn);
        };
      },
      getState: async () => {
        if (local) {
          const state = await local.getState();
          this.localState ??= state;
        }
        return this.combined();
      },
      listChats: async ({ cursor }) => this.history(cursor),
      listProjects: async () => {
        const projects: ProjectFolder[] = [];
        if (local && this.localState?.connection === "ready") {
          try {
            projects.push(...(await local.listProjects()));
          } catch (error) {
            if (!this.state.hosts.size) throw error;
          }
        }
        for (const [key, host] of this.state.hosts) projects.push(...projectList(key, host.snapshot));
        return projects;
      },
    };
    if (!local) Object.assign(overrides, browserDefaults(this));
    else
      Object.assign(overrides, {
        reconnect: async () => {
          this.localState = await local.reconnect();
          return this.combined();
        },
        logout: async () => {
          this.localState = await local.logout();
          return this.combined();
        },
      });
    const methods = new Map<PropertyKey, unknown>();
    this.bridge = new Proxy(overrides as AppBridge, {
      get: (obj, key) => {
        if (Object.hasOwn(obj, key)) return Reflect.get(obj, key);
        if (typeof key !== "string") return;
        if (!methods.has(key))
          methods.set(key, (params?: RequestParams) => this.route(key as keyof AppRequests, params));
        return methods.get(key);
      },
    });
    local?.subscribe((event) => {
      if (event.type === "state") {
        this.localState = event.state as AppState;
        this.emit({ type: "state", state: this.combined() });
      } else this.emit(event);
    });
  }
  start() {
    void this.scan({ action: "list" });
    setInterval(() => {
      void this.poll();
    }, 2400);
  }
  async scan(action: Action = { action: "refresh" }) {
    if (this.scanning && action.action === "refresh") return;
    this.scanning = true;
    try {
      const roster = await this.channel.devices(action);
      this.lastScan = Date.now();
      const hosts = new Map(this.state.hosts);
      for (const [target, live] of hosts) {
        const peer = roster.peers.find((p) => p.trusted && p.device && keyOf(p.device) === target);
        if (!peer || peer.status === "Awaiting host approval" || roster.conflict) {
          hosts.delete(target);
          this.pages.delete(target);
        } else if (!peer.ready) hosts.set(target, { ...live, stale: true });
      }
      this.version++;
      this.publish({ roster, hosts });
      this.emit({ type: "projectsChanged" });
      this.emit({ type: "historyChanged" });
      if (!this.local || this.localState) this.emit({ type: "state", state: this.combined() });
    } catch (error) {
      this.publish({ ...this.state, error: String(error) });
    } finally {
      this.scanning = false;
    }
  }
  private async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (
        !this.state.roster ||
        (this.state.roster.peers.some((p) => p.trusted) && Date.now() - this.lastScan > 30000) ||
        this.state.roster.network.startsWith("Checking")
      ) {
        await this.scan({ action: this.state.roster?.network.startsWith("Checking") ? "list" : "refresh" });
      }
      const version = this.version;
      await Promise.all(
        (this.state.roster?.peers ?? []).map(async (peer) => {
          if (!peer.trusted || !peer.device) return;
          const target = keyOf(peer.device);
          const old = this.state.hosts.get(target);
          let info: LiveHost;
          try {
            const snapshot = (await this.channel.remote({ target, method: "snapshot" })) as Snapshot;
            info = { snapshot, stale: false };
          } catch {
            if (!old || old.stale) return;
            info = { ...old, stale: true };
          }
          if (version !== this.version || JSON.stringify(info) === JSON.stringify(old)) return;
          const hosts = new Map(this.state.hosts);
          hosts.set(target, info);
          this.publish({ ...this.state, hosts });
          this.emit({ type: "state", state: this.combined() });
          if (!info.stale)
            for (const { event, sequence } of info.snapshot.activity) {
              if (sequence > (old?.snapshot.activity.at(-1)?.sequence ?? 0)) {
                this.emit({ ...event, threadId: scope(target, event.threadId) });
              }
            }
          if (
            old?.snapshot.revision !== info.snapshot.revision ||
            old?.stale !== info.stale ||
            JSON.stringify(old?.snapshot.projects) !== JSON.stringify(info.snapshot.projects)
          ) {
            this.emit({ type: "projectsChanged" });
            this.emit({ type: "historyChanged" });
          }
        }),
      );
    } finally {
      this.busy = false;
    }
  }
  private async history(cursor?: string): Promise<Page<ChatSummary>> {
    const cursors: Record<string, string> = cursor ? JSON.parse(cursor) : {};
    const next: Record<string, string> = {};
    const data: ChatSummary[] = [];
    const targets = [...this.state.hosts.keys()];
    if (this.local) targets.push("");
    await Promise.all(
      targets.map(async (target) => {
        if (cursor && !Object.hasOwn(cursors, target)) return;
        const params = { cursor: cursors[target] };
        try {
          const page = target
            ? ((await this.channel.remote({ target, method: "listChats", params })) as Page<ChatSummary>)
            : await this.local!.listChats(params);
          if (!cursor) this.pages.set(target, page);
          if (page.nextCursor) next[target] = page.nextCursor;
          data.push(...page.data.map((chat) => (target ? summary(target, chat) : chat)));
        } catch (error) {
          if (!target && targets.length === 1) throw error;
          if (targets.length === 1 && !this.pages.has(target)) throw error;
          if (!cursor)
            for (const chat of this.pages.get(target)?.data ?? [])
              data.push(target ? summary(target, chat) : chat);
        }
      }),
    );
    data.sort((a, b) => b.updatedAt - a.updatedAt);
    return { data, nextCursor: Object.keys(next).length ? JSON.stringify(next) : null };
  }
  private async send(target: string, params: RequestParams) {
    try {
      return await this.channel.remote({ target, method: "send", params });
    } catch (error) {
      // Reconcile a lost acknowledgement without dispatching the message again.
      const saved = await this.channel
        .remote({ target, method: "delivery", params: { clientId: params.clientId } })
        .catch(() => null);
      if (saved) return saved;
      throw error;
    }
  }
  private async route(method: keyof AppRequests, params?: RequestParams) {
    const id =
      params?.threadId ??
      params?.draftDiscussion?.threadId ??
      params?.projectId ??
      (method === "respondToApproval" ? params?.id : undefined);
    const target = targetOf(id);
    if (id?.startsWith("@") && !target) throw new Error("Invalid remote destination.");
    if (!target) {
      if (!this.local) throw new Error("Choose a host in Work on.");
      const invoke = this.local[method] as (params?: RequestParams) => Promise<unknown>;
      return invoke(params);
    }
    if (method === "getManagedCiOptions") return null;
    if (method === "readMarkdownImage") throw new Error("Open attachments on the host.");
    if (method === "send" && params?.images?.length) throw new Error("Attach files on the host.");
    if (!this.state.hosts.has(target) || this.state.hosts.get(target)?.stale)
      throw new Error("Host offline. Reconnect in Devices.");
    const fields = { ...params };
    if (fields.threadId) fields.threadId = native(fields.threadId);
    if (fields.draftDiscussion) fields.draftDiscussion = { threadId: native(fields.draftDiscussion.threadId) };
    if (fields.projectId) fields.projectId = native(fields.projectId) || undefined;
    if (method === "respondToApproval" && fields.id) fields.id = native(fields.id);
    if (method === "send" && fields.clientId) this.ownIds.set(fields.clientId, target);
    const result =
      method === "send"
        ? await this.send(target, fields)
        : await this.channel.remote({ target, method, params: fields });
    if (method === "readChatSummary") return summary(target, result as ChatSummary);
    if (method === "readChat") {
      const page = result as ChatPage;
      return {
        ...page,
        chat: summary(target, page.chat),
        data: page.data.map((turn) => ({ ...turn, messages: turn.messages.map(remoteMessage) })),
      };
    }
    if (method === "listDraftDiscussions")
      return (result as { threadId: string }[]).map((d) => ({ ...d, threadId: scope(target, d.threadId) }));
    if (method === "send" || method === "branchChat" || method === "approveAshtrayDraft") {
      const reply = result as { threadId: string };
      return { ...reply, threadId: scope(target, reply.threadId) };
    }
    return result;
  }
}

function browserDefaults(network: Network): Partial<AppBridge> {
  let defaults: Awaited<ReturnType<AppBridge["getNewChatDefaults"]>> = { permissions: "read-only", type: "chat" };
  return {
    getNewChatDefaults: async () => defaults,
    setNewChatDefaults: async (value) => {
      defaults = value;
    },
    listModels: async () => [],
    listManagedCi: async () => [],
    listJobReports: async () => [],
    copyMessageText: async ({ text }) => navigator.clipboard.writeText(text),
    openChatLink: async ({ url }) => {
      if (chatLinkUrl(url)) window.open(chatLinkUrl(url), "_blank", "noopener,noreferrer");
    },
    reconnect: async () => {
      await network.scan();
      return network.bridge.getState();
    },
    closeTeleteActivity: async () => {},
  };
}
