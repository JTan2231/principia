import type { AppRequests, ApprovalRequest, ChatSummary, PermissionMode } from "#src/shared/rpc";
import type { ManagedCiScope, ManagedCiSummary } from "#src/shared/managed-ci";
import type { AshtrayStorage } from "./ashtray";
import type { ChatImages } from "#src/main/chat-images";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DraftDiscussionStorage } from "./draft-discussion";
import type { IncomingMessage } from "./transport";
import type { LiveTranscript } from "./transcript";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import type { ThreadItem } from "./generated/v2/ThreadItem";

interface CodexServiceOptions {
  readonly images: Readonly<Pick<ChatImages, "projector" | "inputs" | "readMarkdown">>;
  readonly binary: string;
  readonly owner: string;
  readonly teleteBinDir?: string;
  readonly onJobsChanged: () => void;
  readonly codexHome: string;
  readonly cwd: string;
  readonly openSignInUrl: (url: string) => void;
  readonly chatPermissions?: {
    readonly read: (threadId: string) => Promise<PermissionMode | undefined>;
    readonly write: (threadId: string, value: PermissionMode) => Promise<void>;
    readonly remove: (threadId: string) => Promise<void>;
  };
  readonly ashtray?: AshtrayStorage;
  readonly draftDiscussions?: DraftDiscussionStorage;
  readonly readAshtrayGuidelines?: () => Promise<string | null>;
  readonly readProjectInstructions?: (projectId: string) => Promise<ProjectInstructions | null>;
  readonly managedCi?: {
    readonly begin: (
      request: DeepReadonly<{ threadId: string; clientId: string; cwd: string; scope: ManagedCiScope }>,
    ) => Promise<{ worktree: string }>;
    readonly list: () => Promise<ManagedCiSummary[]>;
    readonly finish: (threadId: string, clientId: string, completed: boolean) => void;
    readonly pendingImplementations: () => Promise<{ threadId: string; clientId: string }[]>;
    readonly remove: (threadId: string) => Promise<void>;
  };
}
type Params<Method extends keyof AppRequests> = DeepReadonly<AppRequests[Method]["params"]>;
type ServerRequest = Extract<IncomingMessage, { type: "request" }>;
type ApprovalItem = Extract<ThreadItem, { type: "commandExecution" | "fileChange" }>;
interface FreshChat {
  chat: ChatSummary;
  cwd: string;
}
interface Submission {
  clientId: string;
  turnRequested: boolean;
  previousTurnId?: string | null;
  interruptSent: boolean;
  transcript: LiveTranscript;
  delegatedTurns: Map<string, string>;
  approvalItems?: Map<string, ApprovalItem>;
  approvals?: Map<string, { request: ApprovalRequest; message: ServerRequest; threadId: string; turnId: string }>;
}

export {
  type ApprovalItem,
  type CodexServiceOptions,
  type FreshChat,
  type Params,
  type ServerRequest,
  type Submission,
};

export type { ProjectInstructions } from "#src/shared/project-instructions";

export type { CodexJobs } from "#src/shared/active-jobs";
