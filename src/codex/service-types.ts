/* oxlint-disable import/max-dependencies -- Service contracts reference the subsystems that supply their types. */
import type { AppRequests, ApprovalRequest, ChatStartingSettings, ChatSummary, ModelSpeed, PermissionMode } from "#src/shared/rpc";
import type { ManagedCiScope, ManagedCiSummary } from "#src/shared/managed-ci";
import type { AshtrayStorage } from "./ashtray";
import type { ChatImages } from "#src/main/chat-images";
import type { DeepReadonly } from "#src/shared/readonly";
import type { DeliveryState } from "./delivery-state";
import type { DraftDiscussionStorage } from "./draft-discussion";
import type { IncomingMessage } from "./transport";
import type { LiveTranscript } from "./transcript";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import type { ThreadItem } from "./generated/v2/ThreadItem";

interface ChatPreference<Value> {
  readonly close: () => Promise<void>;
  readonly read: (threadId: string) => Promise<Value | undefined>;
  readonly write: (threadId: string, value: Value) => Promise<void>;
  readonly remove: (threadId: string) => Promise<void>;
}

interface ChatMedia extends Readonly<Pick<ChatImages, "projector" | "inputs" | "readMarkdown">> {
  readonly videos: Readonly<Pick<ChatImages["videos"], "entries" | "path" | "bind" | "confirm" | "pending" | "unbind" | "hasVideos" | "preview" | "fork" | "retain" | "forget">>;
}

interface CodexServiceOptions {
  readonly images: ChatMedia;
  readonly binary: string;
  readonly owner: string;
  readonly teleteBinDir?: string;
  readonly onJobsChanged: () => void;
  readonly codexHome: string;
  readonly cwd: string;
  readonly openSignInUrl: (url: string) => void;
  readonly chatPermissions?: ChatPreference<PermissionMode>;
  readonly chatSpeeds?: ChatPreference<ModelSpeed>;
  readonly chatStartingSettings?: ChatPreference<ChatStartingSettings>;
  readonly ashtray?: AshtrayStorage;
  readonly draftDiscussions?: DraftDiscussionStorage;
  readonly readAshtrayGuidelines?: (projectId: string) => Promise<string | null>;
  readonly readProjectInstructions?: (projectId: string) => Promise<ProjectInstructions | null>;
  readonly managedCi?: {
    readonly begin: <Value>(
      request: DeepReadonly<{ threadId: string; clientId: string; cwd: string; scope: ManagedCiScope }>,
      dispatch: (worktree: string) => Promise<Value>,
    ) => Promise<Value>;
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
  delivery: DeliveryState;
  pendingStart?: { readonly speed?: ModelSpeed; readonly startingSettings?: ChatStartingSettings; readonly nameInput?: string };
  previousTurnId?: string | null;
  transcript: LiveTranscript;
  delegatedTurns: Map<string, string>;
  approvalItems?: Map<string, ApprovalItem>;
  approvals?: Map<string, { request: ApprovalRequest; message: ServerRequest; threadId: string; turnId: string }>;
}

export {
  type ApprovalItem,
  type ChatPreference,
  type CodexServiceOptions,
  type FreshChat,
  type Params,
  type ServerRequest,
  type Submission,
};

export type { ProjectInstructions } from "#src/shared/project-instructions";

export type { CodexJobs } from "#src/shared/active-jobs";
