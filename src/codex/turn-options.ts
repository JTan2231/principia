import type { AshtrayChat, ModelOption } from "#src/shared/rpc";
import type { AshtrayApprovals } from "./ashtray-approvals";
import type { ChatHistory } from "./chat-history";
import type { CodexProjects } from "./projects";
import type { CodexServiceOptions } from "./service-types";
import type { CodexTransport } from "./transport";
import type { ConversationState } from "./conversation-state";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DraftSaves } from "./draft-saves";
import type { Turn } from "./generated/v2/Turn";

interface Options {
  readonly ashtrayApprovals: Readonly<Pick<AshtrayApprovals, "forget">>;
  readonly conversation: ConversationState;
  readonly settings: Pick<CodexServiceOptions, "ashtray" | "chatPermissions" | "chatSpeeds" | "cwd" | "draftDiscussions" | "images" | "managedCi" | "readAshtrayGuidelines">;
  readonly transport: CodexTransport;
  readonly history: Pick<ChatHistory, "awaitingFirstTurn" | "completedDraftTurn" | "discardChat" | "discussionPosted" | "findClientTurn" | "findTurn" | "projectThreads" | "rememberSpeed" | "resumeIdle" | "startEmpty">;
  readonly projects: Pick<CodexProjects, "requireFolder">;
  readonly draftSaves: ReadonlyMap<string, Promise<AshtrayChat>>;
  readonly completeDraft: DraftSaves["complete"];
  readonly requireReview: (threadId: string, chat: DeepReadonly<AshtrayChat>) => Promise<void>;
  readonly retainRevisionActivity: (threadId: string) => void;
  readonly listModels: () => Promise<ModelOption[]>;
  readonly handleTurn: (threadId: string, turn: Turn) => Promise<void>;
}

export type { Options };
