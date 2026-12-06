import type { AshtrayChat, ChatSummary, Generation, ProjectFolder } from "../shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import { ashtrayDeveloperInstructions, finalDraftText } from "./ashtray";
import type { Turn } from "./generated/v2/Turn";
import { verifyProjectCwd } from "./projects";
import type { CodexProjects } from "./projects";
import type { CodexServiceOptions, FreshChat, Params } from "./service-types";
import { displayTurn, matchesClient, summarize } from "./transcript";
import type { CodexTransport } from "./transport";

type Options = {
  transport: CodexTransport;
  settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "managedCi">;
  projects: Pick<CodexProjects, "requireFolder">;
  fresh: Map<string, FreshChat>;
  draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  ashtrayApprovals: Pick<AshtrayApprovals, "forget" | "isApproved">;
  findGeneration(threadId: string): [string, Generation] | undefined;
  patchGeneration(clientId: string, change: Partial<Generation>): void;
  removeGeneration(threadId: string): void;
  clearRevision(threadId: string): void;
  historyChanged(threadId: string): void;
  completeDraft(threadId: string, attempt: AshtrayChat, output: string | undefined): Promise<AshtrayChat>;
};

const PAGE_SIZE = 25;

export function inProgress(generation: Generation | undefined): boolean {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

export class ChatHistory {
  constructor(private readonly options: Options) {}

  async listChats({ cursor }: Params<"listChats">) {
    const { data, nextCursor } = await this.options.transport.request("thread/list", {
      archived: false,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sourceKinds: ["vscode", "appServer"],
      sortKey: "updated_at",
      sortDirection: "desc",
    });
    const listed = await Promise.all(data.filter(thread => !thread.ephemeral).map(async (thread) => {
      const fresh = this.options.fresh.get(thread.id)?.chat;
      const ashtray = await this.options.settings.ashtray?.read(thread.id);
      const chat = summarize(thread, Boolean(ashtray) || fresh?.type === "ashtray");
      return this.withChatMetadata(fresh && !chat.preview ? { ...fresh, name: chat.name ?? fresh.name } : chat, ashtray);
    }));
    if (cursor) return { data: listed, nextCursor };
    const listedIds = new Set(listed.map(chat => chat.id));
    const pending = [...this.options.fresh.values()].toReversed().flatMap(({ chat }) =>
      chat.preview && !listedIds.has(chat.id) ? [chat] : []);
    return { data: [...pending, ...listed], nextCursor };
  }

  async readChat({ threadId, cursor }: Params<"readChat">) {
    const fresh = this.options.fresh.get(threadId);
    if (fresh) {
      const ashtray = await this.options.settings.ashtray?.read(threadId) ?? this.options.findGeneration(threadId)?.[1].ashtray;
      return {
        chat: await this.withChatMetadata(fresh.chat, ashtray),
        data: [],
        nextCursor: null,
        ...(ashtray ? { ashtray } : {}),
      };
    }
    const [{ thread }, { data, nextCursor }, stored] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.listTurns(threadId, cursor),
      this.options.settings.ashtray?.read(threadId),
    ]);
    let ashtray = stored;
    const pending = this.options.draftSaves.get(threadId);
    if (pending) {
      ashtray = await pending;
    } else if (!cursor && ashtray?.clientId && !ashtray.draft && !ashtray.error &&
               !inProgress(this.options.findGeneration(threadId)?.[1])) {
      const clientId = ashtray.clientId;
      const turn = data.find((item) => matchesClient(item, clientId));
      if (turn?.status === "completed") ashtray = await this.options.completeDraft(threadId, ashtray, finalDraftText(turn.items));
    }
    return {
      chat: await this.withChatMetadata(summarize(thread, Boolean(ashtray)), ashtray),
      data: data.toReversed().map((turn) => displayTurn(turn, ashtray)),
      nextCursor,
      ...(ashtray ? { ashtray } : {}),
    };
  }

  async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    const title = name.trim();
    if (!title) throw new Error("Enter a chat name.");
    await this.options.transport.request("thread/name/set", { threadId, name: title });
    const fresh = this.options.fresh.get(threadId);
    if (fresh) fresh.chat = { ...fresh.chat, name: title };
    const current = this.options.findGeneration(threadId);
    if (current?.[1].chat) this.options.patchGeneration(current[0], { chat: { ...current[1].chat, name: title } });
    this.options.historyChanged(threadId);
  }

  async branchChat({ threadId, beforeTurnId }: Params<"branchChat">) {
    if (await this.options.settings.ashtray?.read(threadId)) throw new Error("Start a new chat to make another Ashtray draft.");
    const { thread: parent } = await this.options.transport.request("thread/read", { threadId });
    const folder = parent.projectId ? await this.options.projects.requireFolder(parent.projectId) : undefined;
    const previous = await this.previousTurn(threadId, beforeTurnId);
    if (!previous) return { threadId: await this.startEmpty(undefined, false, folder) };
    const { thread, cwd } = await this.options.transport.request("thread/fork", {
      threadId,
      lastTurnId: previous.id,
      cwd: folder?.path ?? this.options.settings.cwd,
      sandbox: "read-only",
      approvalPolicy: "never",
      excludeTurns: true,
      ephemeral: false,
    });
    if (folder) {
      verifyProjectCwd(cwd, folder);
      if (thread.projectId !== folder.id) throw new Error("Codex did not copy the project to the new chat.");
    }
    this.options.historyChanged(thread.id);
    return { threadId: thread.id };
  }

  async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    if (await this.options.settings.ashtray?.read(threadId)) throw new Error("Ashtray drafting chats do not support removing turns.");
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    if (thread.historyMode !== "paginated") {
      throw new Error("This saved chat does not support removing later turns.");
    }
    await this.resumeIdle(threadId, thread.projectId ? undefined : this.options.settings.cwd);
    await this.options.transport.request("thread/revert", { threadId, beforeTurnId });
    this.options.removeGeneration(threadId);
    this.options.historyChanged(threadId);
  }

  async deleteChat(threadId: string): Promise<void> {
    await this.options.transport.request("thread/delete", { threadId });
    this.options.clearRevision(threadId);
    await Promise.allSettled([
      this.options.settings.ashtray?.remove?.(threadId),
      this.options.settings.chatPermissions?.remove(threadId),
      this.options.settings.managedCi?.remove(threadId),
    ]);
    this.options.fresh.delete(threadId);
    this.options.ashtrayApprovals.forget(threadId);
    this.options.removeGeneration(threadId);
    this.options.historyChanged(threadId);
  }

  private async withChatMetadata(chat: ChatSummary, ashtray: AshtrayChat | null | undefined): Promise<ChatSummary> {
    const permissions = ashtray ? ashtray.permissions : await this.options.settings.chatPermissions?.read(chat.id);
    const summary = permissions ? { ...chat, permissions } : chat;
    return ashtray ? { ...summary, approved: await this.options.ashtrayApprovals.isApproved(chat.id, ashtray) } : summary;
  }

  async startEmpty(model?: string, ashtray = false, folder?: ProjectFolder): Promise<string> {
    const { thread, cwd } = await this.options.transport.request("thread/start", {
      model,
      projectId: folder?.id,
      cwd: folder?.path ?? this.options.settings.cwd,
      ephemeral: false,
      sandbox: "read-only",
      approvalPolicy: "never",
      developerInstructions: ashtray ? ashtrayDeveloperInstructions : undefined,
    });
    if (folder) {
      verifyProjectCwd(cwd, folder);
      if (thread.projectId !== folder.id) throw new Error("Codex could not assign the new chat to the project.");
    }
    this.options.fresh.set(thread.id, { chat: summarize(thread, ashtray), cwd });
    return thread.id;
  }

  async resumeIdle(threadId: string, cwd: string | undefined, drafting = false): Promise<FreshChat> {
    const { thread, cwd: effectiveCwd, model, reasoningEffort } = await this.options.transport.request("thread/resume", {
      threadId,
      cwd,
      excludeTurns: true,
      sandbox: "read-only",
      approvalPolicy: "never",
      developerInstructions: drafting ? ashtrayDeveloperInstructions : undefined,
    });
    if (thread.status.type === "active") throw new Error("This chat already has an active turn.");
    return { chat: { ...summarize(thread), model, reasoningEffort }, cwd: effectiveCwd };
  }

  async listTurns(threadId: string, cursor?: string) {
    return this.options.transport.request("thread/turns/list", {
      threadId, cursor, limit: PAGE_SIZE, sortDirection: "desc", itemsView: "full",
    });
  }

  async completedDraftTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    const turn = await this.findClientTurn(threadId, clientId);
    return turn?.status === "completed" ? turn : undefined;
  }

  findClientTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    return this.findTurn(threadId, turn => matchesClient(turn, clientId));
  }

  async findTurn(threadId: string, matches: (turn: Turn) => boolean): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.listTurns(threadId, cursor);
      const turn = data.find(candidate => matches(candidate));
      if (turn) return turn;
      if (!nextCursor) return undefined;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a history cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return undefined;
  }

  private async previousTurn(threadId: string, beforeTurnId: string): Promise<Turn | undefined> {
    const visited = new Set<string>();
    let cursor: string | undefined;
    let found = false;
    do {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each response supplies the next page cursor.
      const { data, nextCursor } = await this.listTurns(threadId, cursor);
      for (const turn of data) {
        if (found) return turn;
        if (turn.id === beforeTurnId) {
          if (turn.status === "inProgress") throw new Error("Wait for the selected turn to finish.");
          found = true;
        }
      }
      if (!nextCursor) break;
      if (visited.has(nextCursor)) throw new Error("Codex repeated a history cursor.");
      visited.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    if (!found) throw new Error("The selected turn is no longer in this chat.");
    return undefined;
  }
}
