/* oxlint-disable eslint/max-lines -- Keep chat history mutations and the related Codex thread lifecycle together. */
import type { AshtrayChat, ChatPage, ChatSummary, ChatType, Generation, ModelSpeed, Page, ProjectFolder } from "#src/shared/rpc";
import type { CodexServiceOptions, FreshChat, Params, ProjectInstructions } from "./service-types";
import { ashtrayRecordLabel, discussionInstructions, discussionPreview, finalDraftText } from "./ashtray";
import { chatThread, listChatThreads } from "./chat-list";
import { displayTurn, matchesClient, summarize } from "./transcript";
import { nullable, optional } from "./protocol-fields";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { ChatDeletionScope } from "./chat-deletion";
import type { CodexProjects } from "./projects";
import type { CodexTransport } from "./transport";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DiscussionRecord } from "./draft-discussion";
import type { DraftSaves } from "./draft-saves";
import { ProjectThreads } from "./project-thread";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { TurnHistory } from "./turn-history";
import { chatDeletionScope } from "./chat-deletion";
import { hasText } from "#src/shared/text";
import { speedFromTier } from "#src/shared/model-speed";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "current" | "forget">>;
  readonly conversation: ConversationState;
  readonly transport: CodexTransport;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "chatSpeeds" | "cwd" | "draftDiscussions" | "images" | "managedCi" | "readProjectInstructions">;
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
  public readonly projectThreads: ProjectThreads;

  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The service shares live session state with its owner.
  public constructor(options: Options) {
    super(options.transport);
    this.options = options;
    this.projectThreads = new ProjectThreads(options.transport, options.settings.readProjectInstructions);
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
    const listed = await Promise.all(data.map(async (thread) => this.threadSummary(thread)));
    if (hasText(cursor)) {
      return { data: listed, nextCursor };
    }
    const listedIds = new Set(listed.map((chat: Readonly<ChatSummary>) => chat.id));
    const pending = [...this.options.conversation.fresh.values()].toReversed()
      .map(({ chat }: DeepReadonly<FreshChat>) => chat)
      .filter((chat: DeepReadonly<ChatSummary>) => hasText(chat.preview) && !chat.draftDiscussion && !listedIds.has(chat.id));
    return { data: [...pending, ...listed], nextCursor };
  }

  private async threadSummary(thread: Thread): Promise<ChatSummary> {
    const fresh = this.options.conversation.fresh.get(thread.id)?.chat;
    const ashtray = await this.options.settings.ashtray?.read(thread.id);
    const chat = summarize(thread, fresh?.type);
    if (fresh && !chat.preview) {
      return this.withChatMetadata({ ...fresh, name: chat.name ?? fresh.name }, ashtray);
    }
    return this.withChatMetadata(chat, ashtray);
  }

  public async readChatSummary({ threadId }: Params<"readChatSummary">): Promise<ChatSummary> {
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    return this.threadSummary(thread);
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
      chat: await this.withChatMetadata(summarize(thread), ashtray, discussion),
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
      !stored.observation &&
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
    const ashtray = await this.options.settings.ashtray?.read(threadId);
    if (ashtray?.type === "ashtray-observation") {
      throw new Error("Start a new chat to create another Ashtray observation.");
    }
    if (ashtray) {
      throw new Error(ashtrayMessage);
    }
    const discussion = await this.options.settings.draftDiscussions?.read(threadId);
    if (discussion) {
      throw new Error(`Start another discussion from the saved ${ashtrayRecordLabel(discussion.type)}.`);
    }
  }

  public async branchChat({ threadId, beforeTurnId }: Params<"branchChat">): Promise<{ threadId: string }> {
    await this.checkEditable(threadId, "Start a new chat to make another Ashtray draft.");
    const [previous, settings] = await Promise.all([
      this.previousTurn(threadId, beforeTurnId), this.branchSettings(threadId),
    ]);
    if (!previous) {
      const fresh = await this.startEmpty(settings);
      return { threadId: fresh.chat.id };
    }
    const { thread, serviceTier } = await this.projectThreads.create({
      ...settings, cwd: settings.folder?.path ?? this.options.settings.cwd, fork: { lastTurnId: previous.id, threadId },
    });
    await this.rememberSpeed(thread.id, speedFromTier(serviceTier));
    return { threadId: thread.id };
  }

  public async revertChat({ threadId, beforeTurnId }: Params<"revertChat">): Promise<void> {
    await this.checkEditable(threadId, "Ashtray drafting chats do not support removing turns.");
    const { thread } = await this.options.transport.request("thread/read", { threadId });
    if (thread.historyMode !== "paginated") {
      throw new Error("This saved chat does not support removing later turns.");
    }
    await this.resumeIdle(threadId, defaultCwd(thread.projectId, this.options.settings.cwd), {
      instructions: await this.projectThreads.instructions(thread.projectId),
      linked: hasText(thread.projectId),
    });
    await this.options.transport.request("thread/revert", { beforeTurnId, threadId });
    this.options.conversation.removeGeneration(threadId);
    this.options.conversation.historyChanged(threadId);
  }

  public async deletionScope(threadId: string): Promise<ChatDeletionScope> {
    const { draftDiscussions } = this.options.settings;
    return chatDeletionScope(this.options.transport, threadId, draftDiscussions?.read);
  }

  public async deleteChat(threadId: string, descendants: readonly string[] = []): Promise<string[]> {
    await this.options.transport.request("thread/delete", { threadId });
    const deletedIds = [threadId, ...descendants];
    await Promise.all(deletedIds.map(async (id) => this.clearDeletedChat(id)));
    return deletedIds;
  }

  private async clearDeletedChat(threadId: string): Promise<void> {
    this.options.clearRevision(threadId);
    await Promise.allSettled([
      this.options.settings.ashtray?.remove?.(threadId),
      this.options.settings.chatPermissions?.remove(threadId),
      this.options.settings.chatSpeeds?.remove(threadId),
      this.options.settings.draftDiscussions?.remove(threadId),
      this.options.settings.managedCi?.remove(threadId),
    ]);
    this.options.conversation.fresh.delete(threadId);
    this.projectThreads.forget(threadId);
    this.options.ashtrayApprovals.forget(threadId);
    this.options.conversation.removeGeneration(threadId);
    this.options.conversation.historyChanged(threadId);
  }

  private async withChatMetadata(
    summary: DeepReadonly<ChatSummary>,
    ashtray: DeepReadonly<AshtrayChat | null | undefined>,
    discussion?: DiscussionRecord,
  ): Promise<ChatSummary> {
    const [chat, speed] = await Promise.all([
      this.chatDetails(summary, ashtray, discussion), this.options.settings.chatSpeeds?.read(summary.id),
    ]);
    return { ...chat, speed: speed ?? summary.speed ?? "normal" };
  }

  private async chatDetails(
    chat: DeepReadonly<ChatSummary>,
    ashtray: DeepReadonly<AshtrayChat | null | undefined>,
    discussion?: DiscussionRecord,
  ): Promise<ChatSummary> {
    if (ashtray?.type === "ashtray-observation") {
      return { ...chat, permissions: "read-only", recordName: ashtray.observation?.name, type: ashtray.type };
    }
    if (ashtray) {
      const approved = Boolean(await this.options.ashtrayApprovals.current(chat.id, ashtray).catch(() => nullable()));
      return { ...chat, ...(ashtray.permissions && { permissions: ashtray.permissions }), approved, recordName: ashtray.draft?.name, type: "ashtray" };
    }
    const savedDiscussion = discussion ?? await this.options.settings.draftDiscussions?.read(chat.id);
    if (savedDiscussion) {
      return {
        ...chat,
        draftDiscussion: { draftName: savedDiscussion.draftName, type: savedDiscussion.type },
        permissions: "read-only",
        preview: discussionPreview(savedDiscussion),
      };
    }
    const permissions = await this.options.settings.chatPermissions?.read(chat.id);
    return { ...chat, ...(permissions && { permissions }) };
  }

  public async rememberSpeed(threadId: string, speed: ModelSpeed): Promise<void> {
    const { conversation } = this.options;
    this.updateLiveSpeed(threadId, speed);
    try {
      await this.options.settings.chatSpeeds?.write(threadId, speed);
    } catch {
      conversation.update({ error: "Principia could not save the chat speed." });
    }
    conversation.historyChanged(threadId);
  }

  private updateLiveSpeed(threadId: string, speed: ModelSpeed): void {
    const { conversation } = this.options;
    const fresh = conversation.fresh.get(threadId);
    if (fresh) {
      fresh.chat = { ...fresh.chat, speed };
    }
    const entry = conversation.findGeneration(threadId);
    if (entry?.[1].chat && entry[1].chat.speed !== speed) {
      conversation.patchGeneration(entry[0], { chat: { ...entry[1].chat, speed } });
    }
  }

  private async branchSettings(threadId: string): Promise<{
    folder?: ProjectFolder; instructions: ProjectInstructions | null; model?: string; speed?: ModelSpeed;
  }> {
    const [{ thread }, speed] = await Promise.all([
      this.options.transport.request("thread/read", { threadId }), this.options.settings.chatSpeeds?.read(threadId),
    ]);
    let folder = optional<ProjectFolder>();
    if (hasText(thread.projectId)) { folder = await this.options.projects.requireFolder(thread.projectId); }
    return {
      folder, instructions: await this.projectThreads.instructions(folder?.id), speed,
      ...(speed && speed !== "normal" && { model: optional(thread.model) }),
    };
  }

  public async startEmpty({
    model,
    speed,
    type,
    folder,
    instructions,
    developerInstructions,
  }: DeepReadonly<{
    model?: string; speed?: ModelSpeed; type?: ChatType; folder?: ProjectFolder; instructions: ProjectInstructions | null; developerInstructions?: string;
  }>): Promise<FreshChat> {
    const { thread, cwd, serviceTier } = await this.projectThreads.create({
      cwd: folder?.path ?? this.options.settings.cwd,
      developerInstructions, folder, instructions, model, speed,
    });
    const fresh = { chat: { ...summarize(thread, type), speed: speedFromTier(serviceTier) }, cwd };
    this.options.conversation.fresh.set(thread.id, fresh);
    await this.rememberSpeed(thread.id, fresh.chat.speed);
    return fresh;
  }

  public async resumeIdle(threadId: string, cwd: string | undefined, {
    discussion, developerInstructions, instructions, linked,
  }: DeepReadonly<{
    discussion?: DiscussionRecord; developerInstructions?: string; instructions: ProjectInstructions | null; linked: boolean;
  }>): Promise<FreshChat> {
    const fresh = this.options.conversation.fresh.get(threadId);
    if (fresh && !this.projectThreads.requiresReload(threadId, instructions)) {
      return fresh;
    }
    let workflow = developerInstructions;
    if (discussion) {
      workflow = discussionInstructions(discussion.type);
    }
    const speed = await this.options.settings.chatSpeeds?.read(threadId) ?? fresh?.chat.speed;
    const resumed = await this.projectThreads.resume(threadId, { cwd, fresh: fresh?.chat, instructions, linked, speed, workflow });
    return this.resumedChat(resumed, { discussion, fresh, instructions });
  }

  private async resumedChat(
    // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Use the pinned mutable Thread type with existing summary helpers.
    { thread, cwd, model, reasoningEffort, serviceTier }: Awaited<ReturnType<ProjectThreads["resume"]>>,
    { discussion, fresh, instructions }: DeepReadonly<{ discussion?: DiscussionRecord; fresh?: FreshChat; instructions: ProjectInstructions | null }>,
  ): Promise<FreshChat> {
    if (thread.status.type === "active") {
      throw new Error("This chat already has an active turn.");
    }
    this.projectThreads.remember(thread.id, instructions);
    const chat = fresh?.chat ?? summarize(chatThread(thread, discussion));
    const current = { chat: { ...chat, model, reasoningEffort, speed: speedFromTier(serviceTier) }, cwd };
    if (fresh) {
      this.options.conversation.fresh.set(thread.id, current);
    }
    await this.rememberSpeed(thread.id, current.chat.speed);
    return current;
  }
}

export { ChatHistory, inProgress };
