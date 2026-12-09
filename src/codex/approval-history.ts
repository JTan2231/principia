import type { DeepReadonly } from "#src/shared/readonly";
import type { Turn } from "./generated/v2/Turn";
import { approvalPromptMatchesDraft } from "./ashtray";
import { displayMessage } from "./transcript";
import { hasText } from "#src/shared/text";
import { isDefined } from "#src/shared/optional";

interface LegacyDraft {
  readonly approvals: ReadonlySet<string>;
  readonly clientId: string;
  readonly name: string;
}

class ApprovalHistory {
  private readonly draft: LegacyDraft;
  private readonly prompts: { readonly clientId: string; readonly text: string }[] = [];
  private original?: string;

  public constructor(draft: DeepReadonly<LegacyDraft>) {
    this.draft = draft;
  }

  public visit(turn: Turn): boolean {
    for (const item of turn.items) {
      if (item.type === "userMessage" && hasText(item.clientId)) {
        if (item.clientId === this.draft.clientId) {
          this.original = displayMessage(item)?.text;
        } else if (this.draft.approvals.has(item.clientId)) {
          const prompt = displayMessage(item)?.text;
          if (hasText(prompt)) {
            this.prompts.push({ clientId: item.clientId, text: prompt });
          }
        }
      }
    }
    return isDefined(this.original);
  }

  public approvalClientId(): string | undefined {
    const { original } = this;
    return this.prompts.find(({ text }) => isDefined(original) && approvalPromptMatchesDraft(text, original, this.draft.name))?.clientId;
  }
}

export { ApprovalHistory, type LegacyDraft };
