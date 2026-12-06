import type { ManagedCiScope } from "../shared/managed-ci";
import type { AppRequests, ApprovalRequest, ChatSummary, PermissionMode } from "../shared/rpc";
import type { AshtrayStorage } from "./ashtray";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import type { LiveTranscript } from "./transcript";
import type { IncomingMessage } from "./transport";

export type CodexServiceOptions = {
  binary: string;
  codexHome: string;
  cwd: string;
  openSignInUrl: (url: string) => void;
  chatPermissions?: {
    read(threadId: string): Promise<PermissionMode | undefined>;
    write(threadId: string, value: PermissionMode): Promise<void>;
    remove(threadId: string): Promise<void>;
  };
  ashtray?: AshtrayStorage;
  readAshtrayGuidelines?: () => Promise<string | null>;
  managedCi?: {
    begin(threadId: string, clientId: string, cwd: string, scope: ManagedCiScope): Promise<{ worktree: string }>;
    finish(threadId: string, clientId: string, completed: boolean): void;
    pendingImplementations(): Promise<{ threadId: string; clientId: string }[]>;
    remove(threadId: string): Promise<void>;
  };
};
export type Params<Method extends keyof AppRequests> = AppRequests[Method]["params"];
export type ServerRequest = Extract<IncomingMessage, { type: "request" }>;
export type ApprovalItem = Extract<ThreadItem, { type: "commandExecution" | "fileChange" }>;
export type FreshChat = { chat: ChatSummary; cwd: string };
export type Submission = {
  clientId: string;
  turnRequested: boolean;
  previousTurnId?: string | null;
  interruptSent: boolean;
  transcript: LiveTranscript;
  delegatedTurns: Map<string, string>;
  approvalItems?: Map<string, ApprovalItem>;
  approvals?: Map<string, { request: ApprovalRequest; message: ServerRequest; threadId: string; turnId: string }>;
};
