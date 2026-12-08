import type { CodexServiceOptions } from "./service-types";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Generation } from "#src/shared/rpc";
import type { ServiceComponents } from "./service-components";
import type { Turn } from "./generated/v2/Turn";
import { ashtrayRecordLabel } from "./draft-discussion";
import { discardDiscussion } from "./turn-delivery";
import { hasText } from "#src/shared/text";
import { matchesClient } from "./transcript";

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
    const generation = this.parts.conversation.getGeneration(clientId);
    if (this.parts.conversation.submissions.has(clientId) && generation?.phase !== "unknown") {
      return false;
    }
    const lookup = await this.findTurn(threadId, clientId);
    if (!lookup) {
      return true;
    }
    if (lookup.turn?.status === "inProgress") {
      return true;
    }
    await this.reportTurn({ clientId, threadId }, lookup.turn, generation?.phase === "unknown");
    return false;
  }
  private async reportTurn(
    { clientId, threadId }: Readonly<{ clientId: string; threadId: string }>,
    turn: Turn | undefined,
    unknownPhase: boolean,
  ): Promise<void> {
    if (turn && unknownPhase) {
      await this.parts.turnEvents.handleTurn(threadId, turn);
    } else {
      this.parts.options.managedCi?.finish(threadId, clientId, turn?.status === "completed");
    }
  }

  private async findTurn(threadId: string, clientId: string): Promise<{ turn: Turn | undefined } | undefined> {
    try {
      return { turn: await this.parts.history.findClientTurn(threadId, clientId) };
    } catch {
      // oxlint-disable-next-line eslint/no-undefined -- A failed lookup must be retried, while a missing turn can finish.
      return undefined;
    }
  }
  public async recoverUnknownTurn(clientId: string, generation: DeepReadonly<Generation>): Promise<void> {
    if (!hasText(generation.threadId)) {
      return;
    }
    const { threadId, turnId } = generation;
    try {
      const turn = await this.matchTurn(threadId, turnId, clientId);
      if (this.parts.conversation.getGeneration(clientId) !== generation) {
        return;
      }
      if (turn && turn.status !== "inProgress") {
        await this.parts.turnEvents.handleTurn(threadId, turn);
      } else if (!turn) {
        await this.missingTurn(threadId, clientId, generation);
      }
    } catch {
      // An unmaterialized thread can disappear after the process exits.
    }
  }
  private async matchTurn(
    threadId: string,
    turnId: string | null | undefined,
    clientId: string,
  ): Promise<Turn | undefined> {
    return this.parts.history.findTurn(threadId, (current) => current.id === turnId || matchesClient(current, clientId));
  }
  private async missingTurn(
    threadId: string,
    clientId: string,
    generation: DeepReadonly<Generation>,
  ): Promise<void> {
    if (generation.ashtray?.draft && generation.ashtray.type !== "ashtray-observation") {
      this.missingImplementation(threadId, clientId);
    } else if (generation.chat?.draftDiscussion) {
      const { conversation, transport, options: settings } = this.parts;
      const record = await settings.draftDiscussions?.read(threadId);
      if (record?.firstClientId === clientId && !record.posted && conversation.getGeneration(clientId) === generation) {
        conversation.submissions.delete(clientId);
        await discardDiscussion({ conversation, settings, transport }, threadId, clientId);
        conversation.patchGeneration(clientId, {
          error: `The first question was not delivered. Start a discussion from the saved ${ashtrayRecordLabel(record.type)}.`,
          phase: "failed",
        });
      }
    }
  }
  private missingImplementation(threadId: string, clientId: string): void {
    this.parts.conversation.submissions.delete(clientId);
    this.parts.options.managedCi?.finish(threadId, clientId, false);
    this.parts.conversation.patchGeneration(clientId, {
      error: "No implementation turn was found in this chat. Check the log before approving again.",
      phase: "failed",
    });
  }
}
export { ServiceRecovery };
