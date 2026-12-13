import type {
  AppBridge,
  AppEventListener,
  AppState,
  ChatDeletionPreview,
  ChatDeletionResult,
  ChatPage,
  ChatSummary,
  DraftDiscussion,
  DraftTabStatus,
  JobReportProgress,
  ModelOption,
  Page,
  PermissionMode,
  ProjectFolder,
} from "#src/shared/rpc";
import type { CodexJobs, CodexServiceOptions, Params } from "./service-types";
import type { JobReportContent, ManagedCiSummary } from "#src/shared/managed-ci";
import { finalDraftText, readDraftTabStatus } from "./ashtray";
import { CodexSession } from "./service-session";
import type { DeepReadonly } from "#src/shared/readonly";
import type { JobReportSignal } from "./job-report";
import { draftInvocationAccess } from "./draft-invocation-access";
import { hasText } from "#src/shared/text";
import { optional } from "./protocol-fields";

const ACCOUNT_OPERATION = Symbol("account operation");
const PROJECT_OPERATION = Symbol("project operation");

class CodexService implements Omit<
  AppBridge,
  | `framebook${string}`
  | "pickAttachments"
  | "stageImage" | "readImage"
  | "beginVideo" | "appendVideo" | "finishVideo"
  | "holdVideo" | "releaseVideo" | "readVideo"
  | "subscribe"
  | "addProjectFolder"
  | "openChatLink"
  | "copyMessageText"
  | "getNewChatDefaults"
  | "setNewChatDefaults"
  | "getAshtrayGuidelines"
  | "setAshtrayGuidelines"
  | "getProjectInstructions"
  | "setProjectInstructions"
  | "getManagedCiOptions"
  | "listManagedCi"
  | "managedCiAction"
  | "listJobReports"
  | "startJobReport"
  | "respondToJobReportApproval"
  | "listTeleteConfigs"
  | "openTeleteActivity"
  | "closeTeleteActivity"
  | "loadTeleteConfig"
  | "saveTeleteConfig"
  | "startTeleteDryRun"
  | "cancelTeleteDryRun"
> {
  private readonly session: CodexSession;
  public constructor(options: CodexServiceOptions, emit: AppEventListener) {
    this.session = new CodexSession(options, emit);
  }
  public async originalDraftPermissions(threadId: string): Promise<PermissionMode | undefined> {
    const { options, history, transport } = this.session;
    const draft = await options.ashtray?.read(threadId);
    if (draft?.originalDraftPermissions || !hasText(draft?.clientId)) {
      return draft?.originalDraftPermissions;
    }
    try {
      const turn = await history.completedDraftTurn(threadId, draft.clientId);
      if (turn) {
        const { thread } = await transport.request("thread/read", { threadId });
        return await draftInvocationAccess(options.codexHome, thread, turn.id);
      }
    } catch {
      // The original invocation can be missing from retained history.
    }
    return optional();
  }

  public activeJobs(): CodexJobs {
    return this.session.transport.activeJobs();
  }

  public async getState(): Promise<AppState> {
    return this.session.getState();
  }
  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the connection promise.
  public reconnect(): Promise<AppState> {
    return this.session.reconnect();
  }
  // oxlint-disable-next-line typescript/promise-function-async -- Concurrent callers share the shutdown promise.
  public close(): Promise<void> {
    return this.session.close();
  }
  public async login(): Promise<void> {
    await this.session.mutate(ACCOUNT_OPERATION, async () => this.session.account.login());
  }

  public async cancelLogin(): Promise<void> {
    await this.session.mutate(ACCOUNT_OPERATION, async () => this.session.account.cancelPendingLogin());
  }

  public async logout(): Promise<AppState> {
    return this.session.mutate(ACCOUNT_OPERATION, async () => {
      this.session.names.cancelAll();
      return this.session.account.logout();
    });
  }

  public async listModels(): Promise<ModelOption[]> {
    return this.session.account.listModels();
  }

  public async listProjects(): Promise<ProjectFolder[]> {
    return this.session.projects.listProjects();
  }

  public async addProjectFolder(path: string): Promise<ProjectFolder> {
    return this.session.mutate(PROJECT_OPERATION, async () => this.session.projects.addProjectFolder(path));
  }

  public async listChats(params: Params<"listChats">): Promise<Page<ChatSummary>> {
    return this.session.history.listChats(params);
  }

  public async readChat(params: Params<"readChat">): Promise<ChatPage> {
    return this.session.history.readChat(params);
  }

  public async readChatSummary(params: Params<"readChatSummary">): Promise<ChatSummary> {
    return this.session.history.readChatSummary(params);
  }

  public async readDraftTabStatus({ threadId }: Params<"readDraftTabStatus">): Promise<DraftTabStatus | null> {
    return readDraftTabStatus(this.session, threadId);
  }

  public async listDraftDiscussions({ threadId }: Params<"listDraftDiscussions">): Promise<DraftDiscussion[]> {
    const { history, options } = this.session;
    const records = (await options.draftDiscussions?.list(threadId)) ?? [];
    const checked = await Promise.allSettled(records.map(async (record): Promise<DraftDiscussion | undefined> => {
      if (await history.discussionPosted(record)) {
        return { createdAt: record.createdAt, draftName: record.draftName, threadId: record.threadId, type: record.type };
      }
      return optional();
    }));
    const listed = checked.flatMap((result: Readonly<PromiseSettledResult<DraftDiscussion | undefined>>) => {
      if (result.status === "fulfilled" && result.value) {
        return [result.value];
      }
      return [];
    });
    return listed.toSorted((left, right) => right.createdAt - left.createdAt);
  }

  public async readMarkdownImage({ threadId, path }: Params<"readMarkdownImage">): Promise<string> {
    const { options } = this.session;
    const [{ thread }, records] = await Promise.all([
      this.session.transport.request("thread/read", { threadId }),
      options.managedCi?.list(),
    ]);
    let { cwd } = options;
    if (hasText(thread.projectId)) {
      const folder = await this.session.projects.requireFolder(thread.projectId);
      cwd = folder.path;
    }
    const worktrees = (records ?? [])
      .filter((record: DeepReadonly<ManagedCiSummary>) => record.threadId === threadId)
      .toSorted((left: DeepReadonly<ManagedCiSummary>, right: DeepReadonly<ManagedCiSummary>) => right.created - left.created)
      .map((record: DeepReadonly<ManagedCiSummary>) => record.worktree);
    return options.images.readMarkdown(threadId, [...worktrees, cwd], path);
  }

  public async recordedMessage(threadId: string, clientId: string): Promise<boolean> {
    return hasText(await this.session.history.findClientTurnStatus(threadId, clientId));
  }
  public async send(params: Params<"send">): Promise<{ threadId: string }> {
    if (params.draftDiscussion) {
      const { threadId } = params.draftDiscussion;
      return this.session.startDiscussion(threadId, async () => this.session.turnSubmission.sendMessage(
        params,
        async (sourceId, send) => {
          if (sourceId === threadId) {
            return send();
          }
          return this.session.startDiscussion(sourceId, send);
        },
      ));
    }
    return this.session.mutate(params.threadId, async () => this.session.turnSubmission.sendMessage(params));
  }

  // oxlint-disable-next-line eslint/max-params -- The main process supplies the report identity, evidence, access, and lifecycle.
  public async generateJobReport(
    source: Readonly<{ requestId: string; threadId: string }>,
    evidence: string,
    permissions: PermissionMode,
    update: (progress: DeepReadonly<JobReportProgress>) => void,
    signal: JobReportSignal,
  ): Promise<JobReportContent> {
    return this.session.mutate(optional(), async () => {
      if (this.session.conversation.snapshot.account !== "signedIn") {
        throw new Error("Sign in to Codex to generate a job report.");
      }
      return this.session.jobReports.generate({ chatId: source.threadId, evidence, permissions, requestId: source.requestId, update }, signal);
    });
  }

  // oxlint-disable-next-line typescript/require-await -- The renderer RPC wraps the synchronous approval reply.
  public async respondToJobReportApproval(requestId: string, approvalId: string, approve: boolean): Promise<void> {
    this.session.jobReports.respond(requestId, approvalId, approve);
  }

  public async managedCiProjectPath(projectId: string): Promise<string> {
    const folder = await this.session.projects.requireFolder(projectId);
    return folder.path;
  }

  public async approveAshtrayDraft(params: Params<"approveAshtrayDraft">): Promise<{ threadId: string }> {
    return this.session.mutate(params.threadId, async () => this.session.turnSubmission.approveAshtrayDraft(params));
  }

  public async reviseAshtrayDraft(params: Params<"reviseAshtrayDraft">): Promise<void> {
    await this.session.mutate(params.threadId, async () => {
      if (this.session.conversation.snapshot.account !== "signedIn") {
        throw new Error("Sign in before revising the draft.");
      }
      await this.session.revisions.start(params);
    });
  }

  public async stopAshtrayRevision({ threadId }: Params<"stopAshtrayRevision">): Promise<void> {
    return this.session.revisions.stop(threadId);
  }

  public async retryAshtrayRevisionSave({ threadId }: Params<"retryAshtrayRevisionSave">): Promise<void> {
    const pending = this.session.revisions.pendingSave(threadId);
    return pending ?? this.session.mutate(threadId, async () => this.session.revisions.retrySave(threadId));
  }

  public async respondToApproval(params: Params<"respondToApproval">): Promise<void> {
    return this.session.turnEvents.respondToApproval(params);
  }

  public async stop({ threadId }: Params<"stop">): Promise<void> {
    const current = this.session.conversation.findGeneration(threadId);
    if (current) {
      await this.session.stopGeneration(current[0]);
    }
  }

  public async retryAshtraySave({ threadId }: Params<"retryAshtraySave">): Promise<void> {
    await this.session.mutate(threadId, async () => {
      const ashtray = await this.session.options.ashtray?.read(threadId);
      if (!hasText(ashtray?.clientId) || ashtray.draft || ashtray.observation ||
        (hasText(ashtray.error) && ashtray.canRetrySave !== true)) {
        throw new Error("This chat has no Ashtray save to retry.");
      }
      const turn = await this.session.history.completedDraftTurn(threadId, ashtray.clientId);
      if (!turn) {
        throw new Error("Could not find the completed Ashtray response.");
      }
      const result = await this.session.conversation.drafts.complete(threadId, ashtray, {
        output: finalDraftText(turn.items),
        retry: true,
        turnId: turn.id,
      });
      this.session.conversation.promote(threadId, result);
    });
  }

  public async renameChat(params: Params<"renameChat">): Promise<void> {
    return this.session.mutate(params.threadId, async () => this.session.history.renameChat(params));
  }

  public async previewChatDeletion({ threadId }: Params<"previewChatDeletion">): Promise<ChatDeletionPreview> {
    const { forks } = await this.session.history.deletionScope(threadId);
    return { forks };
  }

  public async deleteChat(params: Params<"deleteChat">): Promise<ChatDeletionResult> {
    return this.session.deleteChat(params);
  }

  public async branchChat(params: Params<"branchChat">): ReturnType<AppBridge["branchChat"]> {
    return this.session.mutate(params.threadId, async () => this.session.history.branchChat(params));
  }

  public async revertChat(params: Params<"revertChat">): Promise<void> {
    return this.session.mutate(params.threadId, async () => this.session.history.revertChat(params));
  }
}
export { CodexService };
