import type { AshtrayChat } from "../shared/rpc";
import { approvalPromptMatchesDraft } from "./ashtray";
import type { Turn } from "./generated/v2/Turn";
import { displayMessage } from "./transcript";

export class AshtrayApprovals {
  private readonly legacy = new Map<string, { draftName: string; clientId: string; approved: Promise<boolean> }>();

  constructor(private readonly findTurn: (threadId: string, matches: (turn: Turn) => boolean) => Promise<Turn | undefined>) {}

  forget(threadId: string) {
    this.legacy.delete(threadId);
  }

  clear() {
    this.legacy.clear();
  }

  async isApproved(threadId: string, { draft, approvedDraftName, clientId, implementationClientIds }: AshtrayChat) {
    if (!draft) return false;
    if (approvedDraftName !== undefined) return approvedDraftName === draft.name;
    const lastApprovalId = implementationClientIds?.at(-1);
    if (!clientId || !implementationClientIds || !lastApprovalId) return false;
    const cached = this.legacy.get(threadId);
    if (cached?.draftName === draft.name && cached.clientId === lastApprovalId) return cached.approved;

    const approved = this.recover(threadId, draft.name, clientId, new Set(implementationClientIds)).catch(() => {
      // Keep history available and retry the lookup on a later read.
      if (this.legacy.get(threadId)?.approved === approved) this.forget(threadId);
      return false;
    });
    this.legacy.set(threadId, { draftName: draft.name, clientId: lastApprovalId, approved });
    return approved;
  }

  private async recover(threadId: string, draftName: string, clientId: string, approvalIds: Set<string>) {
    const prompts: string[] = [];
    let original: string | undefined;
    await this.findTurn(threadId, turn => {
      for (const item of turn.items) {
        if (item.type !== "userMessage" || !item.clientId) continue;
        if (item.clientId === clientId) {
          original = displayMessage(item)?.text;
        } else if (approvalIds.has(item.clientId)) {
          const prompt = displayMessage(item)?.text;
          if (prompt) prompts.push(prompt);
        }
      }
      // The turns are newest first. Approval turns follow the original request.
      return original !== undefined;
    });
    const request = original;
    return request !== undefined && prompts.some(prompt => approvalPromptMatchesDraft(prompt, request, draftName));
  }
}
