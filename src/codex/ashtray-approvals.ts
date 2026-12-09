import { ApprovalHistory } from "./approval-history";
import type { AshtrayChat } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { LegacyDraft } from "./approval-history";
import type { Turn } from "./generated/v2/Turn";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";
import { nullable } from "./protocol-fields";

interface Approval { readonly clientId?: string }

const recordedApproval = (matches: boolean, clientId?: string): Approval | null => {
  if (matches) {
    return { clientId };
  }
  return nullable();
};

const LAST_ID = -1;

type FindTurn = (threadId: string, matches: (turn: Turn) => boolean) => Promise<Turn | undefined>;
class AshtrayApprovals {
  private readonly legacy = new Map<
    string,
    {
      readonly draftName: string;
      readonly clientId: string;
      readonly approved: Promise<Approval | null>;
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

  public async current(threadId: string, chat: DeepReadonly<AshtrayChat>): Promise<Approval | null> {
    const { draft, approvedDraftName, clientId, implementationClientIds } = chat;
    if (!draft) {
      return nullable();
    }
    const lastId = implementationClientIds?.at(LAST_ID);
    if (isDefined(approvedDraftName)) {
      return recordedApproval(approvedDraftName === draft.name, lastId);
    }
    if (!hasText(clientId) || !hasText(lastId) || !implementationClientIds) {
      return nullable();
    }
    return this.legacyApproval(
      threadId,
      { approvals: new Set(implementationClientIds), clientId, name: draft.name },
      lastId,
    );
  }

  private async legacyApproval(threadId: string, draft: DeepReadonly<LegacyDraft>, lastId: string): Promise<Approval | null> {
    const cached = this.legacy.get(threadId);
    if (cached?.draftName === draft.name && cached.clientId === lastId) {
      return cached.approved;
    }
    const history = new ApprovalHistory(draft);
    const approved = this.recover(threadId, history);
    this.legacy.set(threadId, { approved, clientId: lastId, draftName: draft.name, history });
    return approved;
  }

  private async recover(threadId: string, history: Readonly<ApprovalHistory>): Promise<Approval | null> {
    try {
      await this.findTurn(threadId, (turn) => history.visit(turn));
      const clientId = history.approvalClientId();
      if (hasText(clientId)) {
        return { clientId };
      }
      return nullable<Approval>();
    } catch (error) {
      if (this.legacy.get(threadId)?.history === history) {
        this.forget(threadId);
      }
      throw error;
    }
  }
}

export { AshtrayApprovals };
