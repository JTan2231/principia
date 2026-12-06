import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { AshtrayChat, ChatPage, ChatSummary, Generation, Page, ProjectFolder } from "#src/shared/rpc";
import type { CodexServiceOptions, FreshChat, Params } from "./service-types";
import { ashtrayDeveloperInstructions, finalDraftText } from "./ashtray";
import { displayTurn, matchesClient, summarize } from "./transcript";
import type { CodexProjects } from "./projects";
import type { CodexTransport } from "./transport";
import type { ThreadTurnsListResponse } from "./generated/v2/ThreadTurnsListResponse";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { pages } from "./pages";
import { verifyProjectCwd } from "./projects";

interface Options {
  readonly conversation: ConversationState;
  readonly transport: CodexTransport;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "managedCi">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly clearRevision: (threadId: string) => void;
  readonly completeDraft: (threadId: string, attempt: DeepReadonly<AshtrayChat>, output: string | undefined) => Promise<AshtrayChat>;
}

const PAGE_SIZE = 25;

const inProgress = (generation: DeepReadonly<Generation | undefined>): boolean => 
  (
    generation?.phase === "sending" ||
    generation?.phase === "running" ||
    generation?.phase === "stopping" ||
    generation?.phase === "saving"
  )
;

class ChatHistory {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    this.options = options;
  }

  public async listChats({ archived, cursor }: Params<"listChats">): Promise<Page<ChatSummary>> {
    const { data, nextCursor } = await this.options.transport.request("thread/list", {
      archived,
      cursor,
      limit: PAGE_SIZE,
      modelProviders: [],
      sortDirection: "desc",
      sortKey: "updated_at",
      sourceKinds: ["vscode", "appServer"],
    });
    const listed = await Promise.all(
      data
        .filter((thread) => !thread.ephemeral)
        .map(async (thread) => {
          const fresh = archived ? undefined : this.options.conversation.fresh.get(thread.id)?.chat;
          const ashtray = await this.options.settings.ashtray?.read(thread.id);
          const chat = summarize(thread, Boolean(ashtray) || fresh?.type === "ashtray");
          if (fresh && !chat.preview) {
            return { ...fresh, name: chat.name ?? fresh.name };
          }
          return this.withPermissions(chat, ashtray);
        }),
    );
    if (archived || hasText(cursor)) {
      return { data: listed, nextCursor };
    }
    const listedIds = new Set(listed.map((chat: Readonly<ChatSummary>) => chat.id));
    const pending = [...this.options.conversation.fresh.values()]
      .toReversed()
      .flatMap(({ chat }: DeepReadonly<FreshChat>) => { if (chat.preview && !listedIds.has(chat.id)) { return [chat]; } return []; });
    return { data: [...pending, ...listed], nextCursor };
  }

  public async readChat({ threadId, cursor }: Params<"readChat">): Promise<ChatPage> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      const ashtray =
        (await this.options.settings.ashtray?.read(threadId)) ?? this.options.conversation.findGeneration(threadId)?.[1].ashtray;
      return {
        chat: await this.withPermissions(fresh.chat, ashtray),
        data: [],
        nextCursor: null,
        ...(ashtray && { ashtray }),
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
    } else if (
      !hasText(cursor) &&
      hasText(ashtray?.clientId) &&
      !ashtray.draft &&
      !hasText(ashtray.error) &&
      !inProgress(this.options.conversation.findGeneration(threadId)?.[1])
    ) {
      const { clientId } = ashtray;
      const turn = data.find((item) => matchesClient(item, clientId));
      if (turn?.status === "completed") {
        ashtray = await this.options.completeDraft(threadId, ashtray, finalDraftText(turn.items));
      }
    }
    return {
      chat: await this.withPermissions(summarize(thread, Boolean(ashtray)), ashtray),
      data: data.toReversed().map((turn) => displayTurn(turn, ashtray)),
      nextCursor,
      ...(ashtray && { ashtray }),
    };
  }

  public async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    const title = name.trim();
    if (!title) {
      throw new Error("Enter a chat name.");
    }
    await this.options.transport.request("thread/name/set", { name: title, threadId });
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      fresh.chat = { ...fresh.chat, name: title };
    }
    const current = this.options.conversation.findGeneration(threadId);
    if (current?.[1].chat) {
      this.options.conversation.patchGeneration(current[0], { chat: { ...current[1].chat, name: title } });
    }
    this.options.conversation.historyChanged(threadId);
  }

  public async branchChat({ threadId, beforeTurnId }: Params<"branchChat">): Promise<{ threadId: string }> {
    if (await this.options.settings.ashtray?.read(threadId)) {
      throw new Error("Start a new chat to make another Ashtray draft.");
    }
    const { thread: parent } = await this.options.transport.request("thread/read", { threadId });
    const folder = hasText(parent.projectId) ? await this.options.projects.requireFolder(parent.projectId) : undefined;
    const previous = await this.previousTurn(threadId, beforeTurnId);
    if (!previous) {
      return { threadId: await this.startEmpty(undefined, false, folder) };
    }
    const { thread, cwd } = await this.options.transport.request("thread/fork", {
      approvalPolicy: "never",
      cwd: folder?.path ?? this.options.settings.cwd,
      ephemeral: false,
      excludeTurns: true,
      lastTurnId: previous.id,
      sandbox: "read-only",
      threadId,
    });
    if (folder) {
      verifyProjectCwd(cwd, folder);
      if (thread.projectId !== folder.id) {
        throw new Error("Codex did not copy the project to the new chat.");
      }
    }
    this.options.conversation.historyChanged(thread.id);
    return { threadId: thread.id };
  }

  public async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    if (await this.options.settings.ashtray?.read(threadId)) {
      throw new Error("Ashtray drafting chats do not support removing turns.");
    }
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    if (thread.historyMode !== "paginated") {
      throw new Error("This saved chat does not support removing later turns.");
    }
    await this.resumeIdle(threadId, hasText(thread.projectId) ? undefined : this.options.settings.cwd);
    await this.options.transport.request("thread/revert", { beforeTurnId, threadId });
    this.options.conversation.removeGeneration(threadId);
    this.options.conversation.historyChanged(threadId);
  }

  public async removeOrRestore(
    method: "thread/archive" | "thread/unarchive" | "thread/delete",
    threadId: string,
  ): Promise<void> {
    await this.options.transport.request(method, { threadId });
    if (method === "thread/delete") {
      this.options.clearRevision(threadId);
      await Promise.allSettled([
        this.options.settings.ashtray?.remove?.(threadId),
        this.options.settings.chatPermissions?.remove(threadId),
        this.options.settings.managedCi?.remove(threadId),
      ]);
    }
    this.options.conversation.fresh.delete(threadId);
    if (method !== "thread/unarchive") {
      this.options.conversation.removeGeneration(threadId);
    }
    this.options.conversation.historyChanged(threadId);
  }

  private async withPermissions(chat: DeepReadonly<ChatSummary>, ashtray: DeepReadonly<AshtrayChat | null | undefined>): Promise<ChatSummary> {
    const permissions = ashtray ? ashtray.permissions : await this.options.settings.chatPermissions?.read(chat.id);
    if (permissions) { return { ...chat, permissions }; } return chat;
  }

  public async startEmpty(model?: string, ashtray = false, folder?: DeepReadonly<ProjectFolder>): Promise<string> {
    const { thread, cwd } = await this.options.transport.request("thread/start", {
      approvalPolicy: "never",
      cwd: folder?.path ?? this.options.settings.cwd,
      developerInstructions: ashtray ? ashtrayDeveloperInstructions : undefined,
      ephemeral: false,
      model,
      projectId: folder?.id,
      sandbox: "read-only",
    });
    if (folder) {
      verifyProjectCwd(cwd, folder);
      if (thread.projectId !== folder.id) {
        throw new Error("Codex could not assign the new chat to the project.");
      }
    }
    this.options.conversation.fresh.set(thread.id, { chat: summarize(thread, ashtray), cwd });
    return thread.id;
  }

  public async resumeIdle(threadId: string, cwd: string | undefined, drafting = false): Promise<FreshChat> {
    const {
      thread,
      cwd: effectiveCwd,
      model,
      reasoningEffort,
    } = await this.options.transport.request("thread/resume", {
      approvalPolicy: "never",
      cwd,
      developerInstructions: drafting ? ashtrayDeveloperInstructions : undefined,
      excludeTurns: true,
      sandbox: "read-only",
      threadId,
    });
    if (thread.status.type === "active") {
      throw new Error("This chat already has an active turn.");
    }
    return { chat: { ...summarize(thread), model, reasoningEffort }, cwd: effectiveCwd };
  }

  public async listTurns(threadId: string, cursor?: string): Promise<ThreadTurnsListResponse> {
    return this.options.transport.request("thread/turns/list", {
      cursor,
      itemsView: "full",
      limit: PAGE_SIZE,
      sortDirection: "desc",
      threadId,
    });
  }

  public async completedDraftTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    const turn = await this.findClientTurn(threadId, clientId);
    if (turn?.status === "completed") { return turn; } return undefined;
  }

  public async findClientTurn(threadId: string, clientId: string): Promise<Turn | undefined> {
    for await (const data of this.turnPages(threadId)) {
      const turn = data.find((candidate) => matchesClient(candidate, clientId));
      if (turn) {
        return turn;
      }
    }
  }

  private turnPages(threadId: string): AsyncGenerator<readonly Turn[]> {
    return pages( async (cursor) => this.listTurns(threadId, cursor), "history");
  }

  private async previousTurn(threadId: string, beforeTurnId: string): Promise<Turn | undefined> {
    let found = false;
    for await (const data of this.turnPages(threadId)) {
      for (const turn of data) {
        if (found) {
          return turn;
        }
        if (turn.id === beforeTurnId) {
          if (turn.status === "inProgress") {
            throw new Error("Wait for the selected turn to finish.");
          }
          found = true;
        }
      }
    }
    if (!found) {
      throw new Error("The selected turn is no longer in this chat.");
    }
    return undefined;
  }
}

export { ChatHistory, inProgress };
