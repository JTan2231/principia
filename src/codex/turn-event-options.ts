import type { AppEventListener, AshtrayChat } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { AshtrayRevisions } from "./ashtray-revisions";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget">>;
  readonly conversation: ConversationState;
  readonly revisions: Pick<AshtrayRevisions, "notify">;
  readonly emit: AppEventListener;
  readonly interrupt: (clientId: string) => Promise<void>;
  readonly interruptDelegate: (threadId: string, turnId: string) => Promise<void>;
  readonly completeDraft: (threadId: string, attempt: DeepReadonly<AshtrayChat>, output: string | undefined) => Promise<AshtrayChat>;
  readonly finishImplementation: (threadId: string, clientId: string, completed: boolean) => void;
  readonly notifyAccount: (method: string, params: Readonly<Record<string, unknown>>) => boolean;
}

export type { Options };
