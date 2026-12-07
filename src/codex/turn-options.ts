import type { AshtrayChat, ModelOption } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { ChatHistory } from "./chat-history";
import type { CodexProjects } from "./projects";
import type { CodexServiceOptions } from "./service-types";
import type { CodexTransport } from "./transport";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Turn } from "./generated/v2/Turn";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget">>;
  readonly conversation: ConversationState;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "cwd" | "draftDiscussions" | "images" | "managedCi" | "readAshtrayGuidelines">;
  readonly transport: CodexTransport;
  readonly history: Pick<ChatHistory, "completedDraftTurn" | "discussionPosted" | "findClientTurn" | "resumeIdle" | "startEmpty">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly completeDraft: (threadId: string, attempt: DeepReadonly<AshtrayChat>, output: string | undefined) => Promise<AshtrayChat>;
  readonly listModels: () => Promise<ModelOption[]>;
  readonly handleTurn: (threadId: string, turn: Turn) => Promise<void>;
}

export type { Options };
