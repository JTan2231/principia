/* oxlint-disable import/max-dependencies -- Wire the desktop Codex components at the service boundary. */
import type { AppEventListener, AppState, AshtrayChat } from "#src/shared/rpc";
import { CodexProjects, resolveDirectory, verifyProjectCwd } from "./projects";
import type { CodexServiceOptions, Submission } from "./service-types";
import { TurnSubmission, errorMessage } from "./turn-submission";
import { AshtrayApprovals } from "./ashtray-approvals";
import { AshtrayRevisions } from "./ashtray-revisions";
import { ChatHistory } from "./chat-history";
import { CodexAccount } from "./account";
import { CodexTransport } from "./transport";
import { ConversationState } from "./conversation-state";
import { JobReports } from "./job-report";
import type { Thread } from "./generated/v2/Thread";
import type { Turn } from "./generated/v2/Turn";
import { TurnEvents } from "./turn-events";
import { hasText } from "#src/shared/text";
import { requireDraftReview } from "./draft-implementation";

class ServiceComponents {
  public readonly transport: CodexTransport;
  public readonly projects: CodexProjects;
  public readonly history: ChatHistory;
  public readonly turnEvents: TurnEvents;
  public readonly turnSubmission: TurnSubmission;

  public readonly options: CodexServiceOptions;
  public readonly ashtrayApprovals: AshtrayApprovals;
  public readonly revisions: AshtrayRevisions;
  public readonly jobReports: JobReports;

  public readonly account: CodexAccount;

  public readonly conversation: ConversationState;

  // oxlint-disable-next-line eslint/max-statements -- Construct the service components before the transport receives notifications.
  public constructor(
    options: CodexServiceOptions,
    emit: AppEventListener,
    onDisconnect: (error: Readonly<Error>) => void,
  ) {
    this.options = options;
    this.conversation = new ConversationState(emit, options.ashtray);

    this.transport = new CodexTransport(
      options,
      (message) => {
        if (!this.jobReports.receive(message)) {
          this.turnEvents.receive(message);
        }
      },
      (error) => {
        onDisconnect(error);
      },
    );
    this.jobReports = new JobReports(this.transport, options.cwd);
    this.account = new CodexAccount({
      openSignInUrl: options.openSignInUrl,
      state: (): AppState => this.conversation.snapshot,
      transport: this.transport,
      update: (change): void => {
        this.conversation.update(change);
      },
    });
    this.projects = new CodexProjects(this.transport);
    this.ashtrayApprovals = new AshtrayApprovals(async (threadId, matches) => this.history.findTurn(threadId, matches));
    this.history = this.createHistory();
    this.revisions = this.createRevisions();
    this.turnEvents = this.createTurnEvents(emit);
    this.turnSubmission = this.createSubmission();
  }
  private createHistory(): ChatHistory {
    return new ChatHistory({
      ashtrayApprovals: this.ashtrayApprovals,
      clearRevision: (threadId): void => {
        this.revisions.clear(threadId);
      },
      completeDraft: async (threadId, attempt, options): Promise<AshtrayChat> =>
        this.conversation.drafts.complete(threadId, attempt, options),
      conversation: this.conversation,
      draftSaves: this.conversation.drafts.pending,
      projects: this.projects,
      settings: this.options,
      transport: this.transport,
    });
  }
  private createRevisions(): AshtrayRevisions {
    return new AshtrayRevisions({
      ashtray: this.options.ashtray,
      chatSpeeds: this.options.chatSpeeds,
      checkCwd: async (source): Promise<string> => this.checkRevisionCwd(source),
      findTurn: async (threadId, clientId): Promise<Turn | undefined> =>
        this.history.findClientTurn(threadId, clientId),
      images: this.options.images,
      promote: (threadId, ashtray): void => {
        this.conversation.promote(threadId, ashtray);
      },
      publish: (ashtrayRevisions): void => {
        this.conversation.update({ ashtrayRevisions });
      },
      readAshtrayGuidelines: this.options.readAshtrayGuidelines,
      readProjectInstructions: this.options.readProjectInstructions,
      rememberSpeed: async (id, speed) => this.history.rememberSpeed(id, speed),
      requireReview: async (threadId, chat) => requireDraftReview(this, threadId, chat),
      transport: this.transport,
    });
  }
  private createTurnEvents(emit: AppEventListener): TurnEvents {
    return new TurnEvents({
      ashtrayApprovals: this.ashtrayApprovals,
      completeDraft: async (threadId, attempt, options): Promise<AshtrayChat> =>
        this.conversation.drafts.complete(threadId, attempt, options),
      conversation: this.conversation,
      emit,
      finishImplementation: (threadId, clientId, completed): void =>
        this.options.managedCi?.finish(threadId, clientId, completed),
      interrupt: async (clientId): Promise<void> => this.interrupt(clientId),
      interruptDelegate: async (threadId, turnId): Promise<void> => this.interruptDelegate(threadId, turnId),
      notifyAccount: (method, params): boolean => this.account.notifyAccount(method, params),
      rememberSpeed: async (threadId, speed): Promise<void> => this.history.rememberSpeed(threadId, speed),
      rememberStartingSettings: async (id, settings) => this.history.rememberStartingSettings(id, settings),
      revisions: this.revisions,
    });
  }
  private createSubmission(): TurnSubmission {
    return new TurnSubmission({
      ashtrayApprovals: this.ashtrayApprovals,
      completeDraft: async (threadId, attempt, options): Promise<AshtrayChat> =>
        this.conversation.drafts.complete(threadId, attempt, options),
      conversation: this.conversation,
      draftSaves: this.conversation.drafts.pending,
      handleTurn: async (threadId, turn): Promise<void> => this.turnEvents.handleTurn(threadId, turn),
      history: this.history,
      listModels: async () => this.account.listModels(),
      projects: this.projects,
      requireReview: async (threadId, chat) => requireDraftReview(this, threadId, chat),
      retainRevisionActivity: (threadId): void => { this.revisions.retainActivity(threadId); },
      settings: this.options,
      transport: this.transport,
    });
  }

  private async checkRevisionCwd(source: Thread): Promise<string> {
    if (!hasText(source.projectId)) {
      return resolveDirectory(source.cwd);
    }
    const folder = await this.projects.requireFolder(source.projectId);
    const cwd = await resolveDirectory(source.cwd);
    verifyProjectCwd(cwd, folder);
    return cwd;
  }

  public async interrupt(clientId: string): Promise<void> {
    const generation = this.conversation.getGeneration(clientId);
    const submission = this.conversation.submissions.get(clientId);
    if (!hasText(generation?.threadId) || !hasText(generation.turnId) || !submission || submission.interruptSent) {
      return;
    }
    submission.interruptSent = true;
    try {
      await Promise.all([
        this.transport.request("turn/interrupt", { threadId: generation.threadId, turnId: generation.turnId }),
        ...[...submission.delegatedTurns].map(async ([threadId, turnId]: readonly [string, string]) =>
          this.interruptDelegate(threadId, turnId),
        ),
      ]);
    } catch (error) {
      this.restoreRunning(clientId, submission, error);
      throw error;
    }
  }
  private restoreRunning(clientId: string, submission: Submission, error: unknown): void {
    if (
      this.conversation.submissions.get(clientId) === submission &&
      this.conversation.getGeneration(clientId)?.phase === "stopping"
    ) {
      submission.interruptSent = false;
      this.conversation.patchGeneration(clientId, { error: errorMessage(error), phase: "running" });
    }
  }

  private async interruptDelegate(threadId: string, turnId: string): Promise<void> {
    try {
      await this.transport.request("turn/interrupt", { threadId, turnId });
    } catch {
      // Delegated turns can finish while the interrupt is in flight.
    }
  }
}
export { ServiceComponents };
