import type { AppEventListener } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { AshtrayRevisions } from "./ashtray-revisions";
import type { ChatHistory } from "./chat-history";
import type { ConversationState } from "./conversation-state";
import type { DraftSaves } from "./draft-saves";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget">>;
  readonly nameChat: (threadId: string, text: string) => void;
  readonly cancelNaming: (threadId: string, updatedName?: string) => void;
  readonly rememberStartingSettings: ChatHistory["rememberStartingSettings"];
  readonly rememberSpeed: ChatHistory["rememberSpeed"];
  readonly conversation: ConversationState;
  readonly revisions: Pick<AshtrayRevisions, "notify">;
  readonly emit: AppEventListener;
  readonly interrupt: (clientId: string) => Promise<void>;
  readonly interruptDelegate: (threadId: string, turnId: string) => Promise<void>;
  readonly completeDraft: DraftSaves["complete"];
  readonly finishImplementation: (threadId: string, clientId: string, completed: boolean) => void;
  readonly notifyAccount: (method: string, params: Readonly<Record<string, unknown>>) => boolean;
}

export type { Options };
