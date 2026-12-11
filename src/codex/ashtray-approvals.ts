import { ApprovalHistory } from "./approval-history";
import type { AshtrayChat } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DraftApproval } from "#src/shared/draft-review";
import type { LegacyDraft } from "./approval-history";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { recordedApproval } from "#src/shared/draft-review";

const LAST_ID = -1;

type FindTurn = (threadId: string, matches: (turn: Turn) => boolean) => Promise<Turn | undefined>;
class AshtrayApprovals {
  private readonly legacy = new Map<
    string,
    {
      readonly draftName: string;
      readonly clientId: string;
      readonly approved: Promise<DraftApproval>;
      readonly history: ApprovalHistory;
    }
  >();
  private readonly findTurn: FindTurn;

  public constructor(findTurn: FindTurn) {
    this.findTurn = findTurn;
  }

  public forget(threadId: string): void {
    this.legacy.delete(threadId);
  }

  public clear(): void {
    this.legacy.clear();
  }

  public async current(threadId: string, chat: DeepReadonly<AshtrayChat>): Promise<DraftApproval> {
    const recorded = recordedApproval(chat);
    if (recorded) { return recorded; }
    const { draft, clientId, implementationClientIds } = chat;
    const lastId = implementationClientIds?.at(LAST_ID);
    if (!draft || !hasText(clientId) || !hasText(lastId) || !implementationClientIds) {
      return { phase: "unapproved" };
    }
    return this.legacyApproval(
      threadId,
      { approvals: new Set(implementationClientIds), clientId, name: draft.name },
      lastId,
    );
  }

  private async legacyApproval(threadId: string, draft: DeepReadonly<LegacyDraft>, lastId: string): Promise<DraftApproval> {
    const cached = this.legacy.get(threadId);
    if (cached?.draftName === draft.name && cached.clientId === lastId) {
      return cached.approved;
    }
    const history = new ApprovalHistory(draft);
    const approved = this.recover(threadId, history);
    this.legacy.set(threadId, { approved, clientId: lastId, draftName: draft.name, history });
    return approved;
  }

  private async recover(threadId: string, history: Readonly<ApprovalHistory>): Promise<DraftApproval> {
    try {
      await this.findTurn(threadId, (turn) => history.visit(turn));
      const clientId = history.approvalClientId();
      if (hasText(clientId)) {
        return { clientId, phase: "approved" };
      }
      return { phase: "unapproved" };
    } catch (error) {
      if (this.legacy.get(threadId)?.history === history) {
        this.forget(threadId);
      }
      throw error;
    }
  }
}

export { AshtrayApprovals };
