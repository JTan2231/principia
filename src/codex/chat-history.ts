import type { AshtrayChat, ChatPage, ChatSummary, Generation, Page, ProjectFolder } from "#src/shared/rpc";
import type { CodexServiceOptions, FreshChat, Params } from "./service-types";
import { PAGE_SIZE, TurnHistory } from "./turn-history";
import { ashtrayDeveloperInstructions, finalDraftText } from "./ashtray";
import { displayTurn, matchesClient, summarize } from "./transcript";
import { nullable, optional } from "./protocol-fields";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { CodexProjects } from "./projects";
import type { CodexTransport } from "./transport";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { verifyProjectCwd } from "./projects";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget" | "isApproved">>;
  readonly conversation: ConversationState;
  readonly transport: CodexTransport;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "images" | "managedCi">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly clearRevision: (threadId: string) => void;
  readonly completeDraft: (threadId: string, attempt: DeepReadonly<AshtrayChat>, output: string | undefined) => Promise<AshtrayChat>;
}

const inProgress = (generation: DeepReadonly<Generation | undefined>): boolean =>
  generation?.phase === "sending" || generation?.phase === "running" || generation?.phase === "stopping" || generation?.phase === "saving";

const verifyFolder = (
  { cwd, projectId }: Readonly<{ cwd: string; projectId: string | null }>,
  folder: DeepReadonly<ProjectFolder> | undefined,
  mismatch: string,
): void => {
  if (folder) {
    verifyProjectCwd(cwd, folder);
    if (projectId !== folder.id) {
      throw new Error(mismatch);
    }
  }
};

const defaultCwd = (projectId: string | null, cwd: string): string | undefined => {
  if (hasText(projectId)) {
    return optional();
  }
  return cwd;
};

const chatTitle = (name: string): string => {
  const title = name.trim();
  if (!title) {
    throw new Error("Enter a chat name.");
  }
  return title;
};

class ChatHistory extends TurnHistory {
  private readonly options: Options;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    super(options.transport);
    this.options = options;
  }

  public async listChats({ cursor }: Params<"listChats">): Promise<Page<ChatSummary>> {
    const { data, nextCursor } = await this.options.transport.request("thread/list", {
      archived: false,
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
          const fresh = this.options.conversation.fresh.get(thread.id)?.chat;
          const ashtray = await this.options.settings.ashtray?.read(thread.id);
          const chat = summarize(thread, Boolean(ashtray) || fresh?.type === "ashtray");
          if (fresh && !chat.preview) {
            return this.withChatMetadata({ ...fresh, name: chat.name ?? fresh.name }, ashtray);
          }
          return this.withChatMetadata(chat, ashtray);
        }),
    );
    if (hasText(cursor)) {
      return { data: listed, nextCursor };
    }
    const listedIds = new Set(listed.map((chat: Readonly<ChatSummary>) => chat.id));
    const pending = [...this.options.conversation.fresh.values()].toReversed().flatMap(({ chat }: DeepReadonly<FreshChat>) => {
      if (chat.preview && !listedIds.has(chat.id)) {
        return [chat];
      }
      return [];
    });
    return { data: [...pending, ...listed], nextCursor };
  }

  public async readChat({ threadId, cursor }: Params<"readChat">): Promise<ChatPage> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      const ashtray =
        (await this.options.settings.ashtray?.read(threadId)) ?? this.options.conversation.findGeneration(threadId)?.[1].ashtray;
      return {
        chat: await this.withChatMetadata(fresh.chat, ashtray),
        data: [],
        nextCursor: nullable(),
        ...(ashtray && { ashtray }),
      };
    }
    const [{ thread }, stored] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.settings.ashtray?.read(threadId),
    ]);
    const { data, nextCursor } = await this.listTurns(threadId, cursor, thread.historyMode);
    const projectImage = this.options.settings.images.projector(threadId, thread.cwd);
    const ashtray = await this.resolveDraft({ cursor, data, stored, threadId });
    return {
      chat: await this.withChatMetadata(summarize(thread, Boolean(ashtray)), ashtray),
      data: data.toReversed().map((turn) => displayTurn(turn, ashtray, projectImage)),
      nextCursor,
      ...(ashtray && { ashtray }),
    };
  }

  private async resolveDraft({
    cursor,
    data,
    stored,
    threadId,
  }: {
    readonly cursor?: string;
    readonly data: readonly Turn[];
    readonly stored: DeepReadonly<AshtrayChat> | null | undefined;
    readonly threadId: string;
  }): Promise<AshtrayChat | null | undefined> {
    const pending = this.options.draftSaves.get(threadId);
    if (pending) {
      return pending;
    }
    if (
      !hasText(cursor) &&
      hasText(stored?.clientId) &&
      !stored.draft &&
      !hasText(stored.error) &&
      !inProgress(this.options.conversation.findGeneration(threadId)?.[1])
    ) {
      const { clientId } = stored;
      const turn = data.find((item) => matchesClient(item, clientId));
      if (turn?.status === "completed") {
        return this.options.completeDraft(threadId, stored, finalDraftText(turn.items));
      }
    }
    return stored;
  }

  public async renameChat({ threadId, name }: Params<"renameChat">): Promise<void> {
    const title = chatTitle(name);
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
    const folder = await this.parentFolder(threadId);
    const previous = await this.previousTurn(threadId, beforeTurnId);
    if (!previous) {
      return { threadId: await this.startEmpty({ folder }) };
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
    verifyFolder({ cwd, projectId: thread.projectId }, folder, "Codex did not copy the project to the new chat.");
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
    await this.resumeIdle(threadId, defaultCwd(thread.projectId, this.options.settings.cwd));
    await this.options.transport.request("thread/revert", { beforeTurnId, threadId });
    this.options.conversation.removeGeneration(threadId);
    this.options.conversation.historyChanged(threadId);
  }

  public async deleteChat(threadId: string): Promise<void> {
    await this.options.transport.request("thread/delete", { threadId });
    this.options.clearRevision(threadId);
    await Promise.allSettled([
      this.options.settings.ashtray?.remove?.(threadId),
      this.options.settings.chatPermissions?.remove(threadId),
      this.options.settings.managedCi?.remove(threadId),
    ]);
    this.options.conversation.fresh.delete(threadId);
    this.options.ashtrayApprovals.forget(threadId);
    this.options.conversation.removeGeneration(threadId);
    this.options.conversation.historyChanged(threadId);
  }

  private async withChatMetadata(
    chat: DeepReadonly<ChatSummary>,
    ashtray: DeepReadonly<AshtrayChat | null | undefined>,
  ): Promise<ChatSummary> {
    if (ashtray) {
      const approved = await this.options.ashtrayApprovals.isApproved(chat.id, ashtray);
      return { ...chat, ...(ashtray.permissions && { permissions: ashtray.permissions }), approved };
    }
    const permissions = await this.options.settings.chatPermissions?.read(chat.id);
    if (permissions) {
      return { ...chat, permissions };
    }
    return chat;
  }

  private async parentFolder(threadId: string): Promise<ProjectFolder | undefined> {
    const {
      thread: { projectId },
    } = await this.options.transport.request("thread/read", { threadId });
    if (hasText(projectId)) {
      return this.options.projects.requireFolder(projectId);
    }
    return optional();
  }

  public async startEmpty({
    model,
    ashtray = false,
    folder,
  }: DeepReadonly<{ model?: string; ashtray?: boolean; folder?: ProjectFolder }>): Promise<string> {
    const { thread, cwd } = await this.options.transport.request("thread/start", {
      approvalPolicy: "never",
      cwd: folder?.path ?? this.options.settings.cwd,
      ...(ashtray && { developerInstructions: ashtrayDeveloperInstructions }),
      ephemeral: false,
      model,
      projectId: folder?.id,
      sandbox: "read-only",
    });
    verifyFolder({ cwd, projectId: thread.projectId }, folder, "Codex could not assign the new chat to the project.");
    this.options.conversation.fresh.set(thread.id, { chat: summarize(thread, ashtray), cwd });
    return thread.id;
  }

  public async resumeIdle(threadId: string, cwd?: string, drafting = false): Promise<FreshChat> {
    const {
      thread,
      cwd: effectiveCwd,
      model,
      reasoningEffort,
    } = await this.options.transport.request("thread/resume", {
      approvalPolicy: "never",
      cwd,
      ...(drafting && { developerInstructions: ashtrayDeveloperInstructions }),
      excludeTurns: true,
      sandbox: "read-only",
      threadId,
    });
    if (thread.status.type === "active") {
      throw new Error("This chat already has an active turn.");
    }
    return { chat: { ...summarize(thread), model, reasoningEffort }, cwd: effectiveCwd };
  }
}

export { ChatHistory, inProgress };
