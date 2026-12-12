import type { CodexServiceOptions, Submission } from "./service-types";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Generation } from "#src/shared/rpc";
import type { ServiceComponents } from "./service-components";
import type { Turn } from "./generated/v2/Turn";
import { ashtrayRecordLabel } from "./draft-discussion";
import { discardDiscussion } from "./turn-delivery";
import { hasText } from "#src/shared/text";
import { isMissingThread } from "./rpc-error";
import { matchesClient } from "./transcript";

type HistoryResult =
  | { readonly status: "unavailable" | "missing" | "inProgress" }
  | { readonly status: "terminal"; readonly turn: Turn };

const RECOVERY_RETRY_MS = 15_000;
class ServiceRecovery {
  private readonly parts: ServiceComponents;
  private readonly closing: () => boolean;
  private timer?: ReturnType<typeof setTimeout>;
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- Recovery updates the live session.
  public constructor(parts: ServiceComponents, closing: () => boolean) {
    this.parts = parts;
    this.closing = closing;
  }
  public cancel(): void {
    clearTimeout(this.timer);
  }
  public async recoverPendingVideos(): Promise<void> {
    const { videos } = this.parts.options.images;
    for (const { threadId, clientId } of videos.pending()) {
      const submission = this.parts.conversation.submissions.get(clientId);
      if (!submission || submission.delivery.stage === "unknown") {
        try {
          // oxlint-disable-next-line eslint/no-await-in-loop -- Bound history reads to one interrupted send at a time.
          await this.recoverVideo(threadId, clientId);
        } catch {
          // Keep the pending copy if the chat or video storage is temporarily unavailable.
        }
      }
    }
  }

  private async recoverVideo(threadId: string, clientId: string): Promise<void> {
    const { videos } = this.parts.options.images;
    let recorded = false;
    try {
      recorded = hasText(await this.parts.history.findClientTurnStatus(threadId, clientId));
    } catch (error) {
      if (!isMissingThread(error, threadId)) {
        throw error;
      }
    }
    if (recorded) {
      await videos.confirm(threadId, clientId);
      return;
    }
    await videos.unbind(threadId, clientId);
  }

  public async recoverManagedImplementations(): Promise<void> {
    const ci = this.parts.options.managedCi;
    if (!ci || this.closing() || this.parts.conversation.snapshot.connection !== "ready") {
      return;
    }
    if (await this.shouldRetry(ci)) {
      this.scheduleRetry();
    }
  }
  private async shouldRetry(ci: NonNullable<CodexServiceOptions["managedCi"]>): Promise<boolean> {
    let retry = false;
    try {
      const pending = await ci.pendingImplementations();
      for (const { threadId, clientId } of pending) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- Reconcile managed turns in their reported order.
        if (await this.reconcile(threadId, clientId)) {
          retry = true;
        }
      }
    } catch {
      retry = true;
    }
    return retry;
  }
  private scheduleRetry(): void {
    this.cancel();
    this.timer = setTimeout(() => {
      void this.recoverManagedImplementations();
    }, RECOVERY_RETRY_MS);
  }
  private async reconcile(threadId: string, clientId: string): Promise<boolean> {
    const { conversation } = this.parts;
    const submission = conversation.submissions.get(clientId);
    const generation = conversation.getGeneration(clientId);
    if (submission && submission.delivery.stage !== "unknown") {
      return false;
    }
    const result = await this.findTurn(threadId, clientId, generation?.turnId);
    if (conversation.getGeneration(clientId) !== generation || conversation.submissions.get(clientId) !== submission) {
      return true;
    }
    return this.reportManagedTurn({ clientId, threadId }, submission, result);
  }

  private async reportManagedTurn(
    { clientId, threadId }: Readonly<{ clientId: string; threadId: string }>,
    submission: Submission | undefined,
    result: HistoryResult,
  ): Promise<boolean> {
    if (result.status === "unavailable" || result.status === "inProgress") {
      return true;
    }
    const generation = this.parts.conversation.getGeneration(clientId);
    if (submission && generation) {
      await this.applyHistory(submission, generation, result);
    } else {
      this.parts.options.managedCi?.finish(threadId, clientId, result.status === "terminal" && result.turn.status === "completed");
    }
    return false;
  }

  private async findTurn(threadId: string, clientId: string, turnId?: string | null): Promise<HistoryResult> {
    try {
      const turn = await this.parts.history.findTurn(threadId, (current) => current.id === turnId || matchesClient(current, clientId));
      if (!turn) {
        return { status: "missing" };
      }
      if (turn.status === "inProgress") {
        return { status: "inProgress" };
      }
      return { status: "terminal", turn };
    } catch {
      return { status: "unavailable" };
    }
  }

  public async recoverUnknownTurn(submission: Submission): Promise<void> {
    const { conversation } = this.parts;
    const { clientId } = submission;
    const generation = conversation.getGeneration(clientId);
    if (!hasText(generation?.threadId)) {
      return;
    }
    const result = await this.findTurn(generation.threadId, clientId, generation.turnId);
    if (conversation.getGeneration(clientId) === generation && conversation.submissions.get(clientId) === submission) {
      await this.applyHistory(submission, generation, result);
    }
  }

  private async applyHistory(submission: Submission, generation: DeepReadonly<Generation>, result: HistoryResult): Promise<void> {
    const { threadId } = generation;
    if (!hasText(threadId)) {
      return;
    }
    if (result.status === "terminal") {
      await this.parts.turnEvents.handleTurn(threadId, result.turn);
    } else if (result.status === "missing") {
      await this.missingTurn(submission, threadId, generation);
    }
  }

  private async missingTurn(submission: Submission, threadId: string, generation: DeepReadonly<Generation>): Promise<void> {
    if (generation.ashtray?.draft && generation.ashtray.type !== "ashtray-observation") {
      const error = "No implementation turn was found in this chat. Check the log before approving again.";
      if (this.parts.conversation.transition(submission, "missing", { error })) {
        this.parts.options.managedCi?.finish(threadId, submission.clientId, false);
      }
    } else if (generation.chat?.draftDiscussion) {
      await this.missingDiscussion(submission, threadId, generation);
    }
  }

  private async missingDiscussion(submission: Submission, threadId: string, generation: DeepReadonly<Generation>): Promise<void> {
    const { conversation, transport, options: settings } = this.parts;
    const { clientId } = submission;
    const record = await settings.draftDiscussions?.read(threadId);
    if (record?.firstClientId !== clientId || record.posted || conversation.getGeneration(clientId) !== generation) {
      return;
    }
    const error = `The first question was not delivered. Start a discussion from the saved ${ashtrayRecordLabel(record.type)}.`;
    if (conversation.transition(submission, "missing", { error })) {
      await discardDiscussion({ conversation, settings, transport }, threadId, clientId);
    }
  }
}
export { ServiceRecovery };
