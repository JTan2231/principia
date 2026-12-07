import type { AshtrayChat, ChatPage, ChatSummary, Generation, Page, ProjectFolder } from "#src/shared/rpc";
import type { CodexServiceOptions, FreshChat, Params } from "./service-types";
import { ashtrayDeveloperInstructions, discussionInstructions, discussionPreview, finalDraftText } from "./ashtray";
import { chatThread, listChatThreads } from "./chat-list";
import { displayTurn, matchesClient, summarize } from "./transcript";
import { nullable, optional } from "./protocol-fields";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { CodexProjects } from "./projects";
import type { CodexTransport } from "./transport";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionRecord } from "./draft-discussion";
import type { DraftSaves } from "./draft-saves";
import type { Turn } from "./generated/v2/Turn";
import { TurnHistory } from "./turn-history";
import { hasText } from "#src/shared/text";
import { verifyThreadFolder } from "./projects";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget" | "isApproved">>;
  readonly conversation: ConversationState;
  readonly transport: CodexTransport;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "draftDiscussions" | "images" | "managedCi">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly clearRevision: (threadId: string) => void;
  readonly completeDraft: DraftSaves["complete"];
}

const inProgress = (generation: DeepReadonly<Generation | undefined>): boolean =>
  generation?.phase === "sending" || generation?.phase === "running" || generation?.phase === "stopping" || generation?.phase === "saving";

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
    const { data, nextCursor } = await listChatThreads(
      this.options.transport,
      async (threadId) => {
        const record = await this.options.settings.draftDiscussions?.read(threadId);
        return Boolean(record && await this.discussionPosted(record).catch(() => false));
      },
      cursor,
    );
    const listed = await Promise.all(data.map(async (thread) => {
      const fresh = this.options.conversation.fresh.get(thread.id)?.chat;
      const ashtray = await this.options.settings.ashtray?.read(thread.id);
      const chat = summarize(thread, Boolean(ashtray) || fresh?.type === "ashtray");
      if (fresh && !chat.preview) {
        return this.withChatMetadata({ ...fresh, name: chat.name ?? fresh.name }, ashtray);
      }
      return this.withChatMetadata(chat, ashtray);
    }));
    if (hasText(cursor)) {
      return { data: listed, nextCursor };
    }
    const listedIds = new Set(listed.map((chat: Readonly<ChatSummary>) => chat.id));
    const pending = [...this.options.conversation.fresh.values()].toReversed()
      .map(({ chat }: DeepReadonly<FreshChat>) => chat)
      .filter((chat: DeepReadonly<ChatSummary>) => hasText(chat.preview) && !chat.draftDiscussion && !listedIds.has(chat.id));
    return { data: [...pending, ...listed], nextCursor };
  }

  public async readChat({ threadId, cursor }: Params<"readChat">): Promise<ChatPage> {
    const discussion = await this.options.settings.draftDiscussions?.read(threadId);
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh) {
      const ashtray =
        (await this.options.settings.ashtray?.read(threadId)) ?? this.options.conversation.findGeneration(threadId)?.[1].ashtray;
      return {
        chat: await this.withChatMetadata(fresh.chat, ashtray, discussion),
        data: [],
        nextCursor: nullable(),
        ...(ashtray && { ashtray }),
      };
    }
    const [{ thread }, stored] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }),
      this.options.settings.ashtray?.read(threadId),
    ]);
    const { data, nextCursor } = await this.chatTurns({
      cursor, discussion, historyMode: chatThread(thread, discussion).historyMode, threadId,
    });
    const projectImage = this.options.settings.images.projector(threadId, thread.cwd);
    const ashtray = await this.resolveDraft({ cursor, data, stored, threadId });
    return {
      chat: await this.withChatMetadata(summarize(thread, Boolean(ashtray)), ashtray, discussion),
      data: data.toReversed().map((turn) => displayTurn(turn, { ashtray, discussion, projectImage })),
      nextCursor,
      ...(ashtray && { ashtray }),
    };
  }

  public async discussionPosted(record: DiscussionRecord): Promise<boolean> {
    return record.posted || Boolean(await this.findClientTurn(record.threadId, record.firstClientId));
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
        return this.options.completeDraft(threadId, stored, { output: finalDraftText(turn.items), turnId: turn.id });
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

  private async checkEditable(threadId: string, ashtrayMessage: string): Promise<void> {
    if (await this.options.settings.ashtray?.read(threadId)) {
      throw new Error(ashtrayMessage);
    }
    if (await this.options.settings.draftDiscussions?.read(threadId)) {
      throw new Error("Start another discussion from the saved draft.");
    }
  }

  public async branchChat({ threadId, beforeTurnId }: Params<"branchChat">): Promise<{ threadId: string }> {
    await this.checkEditable(threadId, "Start a new chat to make another Ashtray draft.");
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
    verifyThreadFolder({ cwd, projectId: thread.projectId }, folder, "Codex did not copy the project to the new chat.");
    this.options.conversation.historyChanged(thread.id);
    return { threadId: thread.id };
  }

  public async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    await this.checkEditable(threadId, "Ashtray drafting chats do not support removing turns.");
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
      this.options.settings.draftDiscussions?.remove(threadId),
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
    discussion?: DiscussionRecord,
  ): Promise<ChatSummary> {
    if (ashtray) {
      const approved = await this.options.ashtrayApprovals.isApproved(chat.id, ashtray);
      return { ...chat, ...(ashtray.permissions && { permissions: ashtray.permissions }), approved };
    }
    const savedDiscussion = discussion ?? await this.options.settings.draftDiscussions?.read(chat.id);
    if (savedDiscussion) {
      return {
        ...chat,
        draftDiscussion: { draftName: savedDiscussion.draftName },
        permissions: "read-only",
        preview: discussionPreview(savedDiscussion),
      };
    }
    const permissions = await this.options.settings.chatPermissions?.read(chat.id);
    return { ...chat, ...(permissions && { permissions }) };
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
    developerInstructions,
  }: DeepReadonly<{ model?: string; ashtray?: boolean; folder?: ProjectFolder; developerInstructions?: string }>): Promise<string> {
    const instructions = (ashtray && ashtrayDeveloperInstructions) || developerInstructions;
    const { thread, cwd } = await this.options.transport.request("thread/start", {
      approvalPolicy: "never",
      cwd: folder?.path ?? this.options.settings.cwd,
      developerInstructions: instructions,
      ephemeral: false,
      model,
      projectId: folder?.id,
      sandbox: "read-only",
    });
    verifyThreadFolder({ cwd, projectId: thread.projectId }, folder, "Codex could not assign the new chat to the project.");
    this.options.conversation.fresh.set(thread.id, { chat: summarize(thread, ashtray), cwd });
    return thread.id;
  }

  public async resumeIdle(threadId: string, cwd?: string, { discussion, drafting }: Readonly<{
    discussion?: DiscussionRecord; drafting?: boolean;
  }> = {}): Promise<FreshChat> {
    let instructions = optional<string>();
    if (discussion) {
      instructions = discussionInstructions;
    } else if (drafting === true) {
      instructions = ashtrayDeveloperInstructions;
    }
    const { thread, cwd: effectiveCwd, model, reasoningEffort } = await this.options.transport.request("thread/resume", {
      approvalPolicy: "never",
      cwd,
      developerInstructions: instructions,
      excludeTurns: true,
      sandbox: "read-only",
      threadId,
    });
    if (thread.status.type === "active") {
      throw new Error("This chat already has an active turn.");
    }
    return { chat: { ...summarize(chatThread(thread, discussion)), model, reasoningEffort }, cwd: effectiveCwd };
  }
}

export { ChatHistory, inProgress };
