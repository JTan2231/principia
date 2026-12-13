import type { Action, RemoteCall, Roster } from "#devices/types";
import type { AshtrayConnectionComment, AshtrayDraft, AshtrayObservation, DraftTabStatus, RevisionState } from "./ashtray";
import type { AttachmentRequests, ChatImage, Request } from "./chat-attachments";
import type { ChatStartingSettings, ModelOption, ModelSpeed } from "./model-speed";
import type { EditorAction, FramebookRequests } from "./framebook";
import type { JobReportState, ManagedCiAction, ManagedCiOptions, ManagedCiScope, ManagedCiSummary } from "./managed-ci";
import type { Origin, TurnActivityStatus } from "./active-jobs";
import type { TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult, TeleteDryRun } from "./telete-configuration";
import type { TeleteDashboardSnapshot, TeleteDashboardUpdate } from "./telete-dashboard";
import type { DeepReadonly } from "./readonly";
import type { DraftReviewState } from "./draft-review";
import type { ProjectInstructions } from "./project-instructions";
import type { QuotaLimit } from "./quota";
import type { RPCSchema } from "electrobun/view";

type TurnStatus = "inProgress" | "completed" | "interrupted" | "failed";

type ChatType = "chat" | "ashtray" | "ashtray-observation";
type PermissionMode = "read-only" | "ask" | "full-access";

interface NewChatDefaults {
  type?: ChatType;
  model?: string;
  effort?: string;
  speed?: ModelSpeed;
  permissions?: PermissionMode;
}

interface ApprovalRequest {
  id: string;
  kind: "command" | "file" | "network" | "terminal";
  detail: string;
  cwd?: string;
  reason?: string;
  delegated?: boolean;
}

interface JobReportProgress {
  text?: string;
  approval?: ApprovalRequest;
}

interface AshtrayChat {
  /** Null selects Profile workspace. Older records omit the project ID. */
  projectId?: string | null;
  type?: "ashtray-observation";
  observation?: AshtrayObservation;
  draft: AshtrayDraft | null;
  draftSource?: { readonly threadId: string; readonly turnId: string };
  error?: string;
  clientId?: string;
  permissions?: PermissionMode;
  originalDraftPermissions?: PermissionMode;
  implementationClientIds?: readonly string[];
  /** Null marks an unapproved revision. Older records omit this field. */
  approvedDraftName?: string | null;
  canRetrySave?: boolean;
}

type AshtrayRevision = RevisionState & {
  readonly draftName: string;
  readonly revisionId: string;
  readonly activity: readonly ActivityMessage[];
};

interface DraftDiscussion {
  readonly type?: "ashtray-observation";
  readonly threadId: string;
  readonly draftName: string;
  readonly createdAt: number;
}

interface ChatSummary extends Origin {
  id: string;
  path: string | null;
  recordName?: string;
  name: string | null;
  preview: string;
  updatedAt: number;
  historyMode: "legacy" | "paginated";
  model: string | null;
  reasoningEffort: string | null;
  speed?: ModelSpeed;
  type?: ChatType;
  draftDiscussion?: Pick<DraftDiscussion, "draftName" | "type">;
  approved?: boolean;
  permissions?: PermissionMode;
  projectId?: string | null;
}

interface ChatDeletionFork {
  readonly id: string;
  readonly name: string;
  readonly type: "chat" | "ashtray-revision" | "draft-discussion" | "observation-discussion";
  readonly archived: boolean;
}

interface ChatDeletionPreview {
  forks: ChatDeletionFork[];
}

interface ChatDeletionResult {
  deletedIds: string[];
  error?: string;
  preview?: ChatDeletionPreview;
}

interface ProjectFolder { id: string; name: string; path: string; }

interface MessageContent {
  images?: readonly ChatImage[];
  id: string;
  text: string;
  clientId?: string;
}

type ActivityMessage = MessageContent & {
  kind: "activity";
  activity: {
    commentary?: true;
    label: string;
    runningLabel: string;
    status: TurnActivityStatus;
  };
};

type Message = ActivityMessage | (MessageContent & (
  { kind: "user"; } | { kind: "assistant"; phase?: "commentary" | "partial_answer" | "final_answer" | null; }
));

interface ChatTurn extends Origin {
  id: string;
  status: TurnStatus;
  messages: readonly Message[];
}

interface Page<Item> { data: Item[]; nextCursor: string | null; }

type ChatPage = Page<ChatTurn> & { chat: ChatSummary; ashtray?: AshtrayChat; draftReview?: DraftReviewState; };

interface Generation extends Origin {
  threadId: string | null;
  /** Initial sidebar entry until the chat appears in history. */
  chat?: ChatSummary;
  turnId: string | null;
  phase: "sending" | "running" | "stopping" | "saving" | "completed" | "interrupted" | "failed" | "unknown";
  messages: readonly Message[];
  error: string | null;
  approvals?: readonly ApprovalRequest[];
  ashtray?: AshtrayChat;
}

interface AppState {
  connection: "connecting" | "ready" | "offline";
  account: "unknown" | "signedOut" | "signingIn" | "signedIn";
  quota?: "unavailable" | readonly QuotaLimit[];
  /** Keyed by client message ID, including sends that have no thread ID yet. */
  generations: Record<string, Generation>;
  ashtrayRevisions?: Partial<Record<string, AshtrayRevision>>;
  error: string | null;
}

type AppEvent =
  | { type: "state"; state: AppState; }
  | { type: "historyChanged"; threadId?: string; }
  | { type: "chatDeleted"; threadId: string; }
  | (Origin & { type: "chatActivity"; threadId: string; turnId: string; message: ActivityMessage; })
  | { type: "projectsChanged"; }
  | { type: "jobReportChanged"; report: JobReportState; }
  | { type: "managedCiChanged"; summary: ManagedCiSummary; }
  | { type: "teleteActivityChanged"; update: TeleteDashboardUpdate; }
  | { type: "teleteDryRunChanged"; run: TeleteDryRun; };

interface AppRequests extends AttachmentRequests, FramebookRequests {
  getState: Request<undefined, AppState>;
  getNewChatDefaults: Request<undefined, NewChatDefaults>;
  setNewChatDefaults: Request<NewChatDefaults, void>;
  getAshtrayGuidelines: Request<{ projectId: string; }, string | null>;
  setAshtrayGuidelines: Request<{ projectId: string; guidelines: string; }, void>;
  reconnect: Request<undefined, AppState>;
  login: Request<undefined, void>;
  cancelLogin: Request<undefined, void>;
  logout: Request<undefined, AppState>;
  listModels: Request<undefined, ModelOption[]>;
  listProjects: Request<undefined, ProjectFolder[]>;
  addProjectFolder: Request<undefined, ProjectFolder | null>;
  getProjectInstructions: Request<{ projectId: string; }, ProjectInstructions | null>;
  setProjectInstructions: Request<ProjectInstructions & { projectId: string; }, void>;
  openChatLink: Request<{ url: string; }, void>;
  copyMessageText: Request<{ text: string; }, void>;
  listChats: Request<{ cursor?: string; }, Page<ChatSummary>>;
  listDraftDiscussions: Request<{ threadId: string; }, DraftDiscussion[]>;
  readChat: Request<{ threadId: string; cursor?: string; }, ChatPage>;
  readChatSummary: Request<{ threadId: string; }, ChatSummary>;
  readDraftTabStatus: Request<{ threadId: string; }, DraftTabStatus | null>;
  send: Request<{
    images?: readonly ChatImage[];
    clientId?: string;
    threadId?: string;
    projectId?: string;
    text: string;
    model?: string;
    effort?: string;
    speed?: ModelSpeed;
    draftDiscussion?: { readonly threadId: string; };
    permissions?: PermissionMode;
    type?: ChatType;
  }, { threadId: string; }>;
  respondToApproval: Request<{ id: string; decision: "accept" | "decline"; }, void>;
  getManagedCiOptions: Request<{ projectId: string; }, ManagedCiOptions | null>;
  listManagedCi: Request<undefined, ManagedCiSummary[]>;
  listJobReports: Request<undefined, JobReportState[]>;
  startJobReport: Request<{ threadId: string; clientId: string; jobId: string; }, void>;
  respondToJobReportApproval: Request<{
    threadId: string; clientId: string; requestId: string; approvalId: string; approve: boolean;
  }, void>;
  openTeleteActivity: Request<{ subscriptionId: string; }, TeleteDashboardSnapshot>;
  closeTeleteActivity: Request<{ subscriptionId: string; }, void>;
  listTeleteConfigs: Request<{ projectId: string; }, TeleteConfigFile[]>;
  loadTeleteConfig: Request<{ projectId: string; path: string; }, TeleteConfigDocument>;
  saveTeleteConfig: Request<TeleteConfigDocument & { projectId: string; }, TeleteConfigSaveResult>;
  startTeleteDryRun: Request<{ projectId: string; path: string; source: string; runId: string; }, void>;
  cancelTeleteDryRun: Request<{ runId: string; }, void>;
  managedCiAction: Request<{ threadId: string; clientId: string; action: ManagedCiAction; revision?: string; }, void>;
  approveAshtrayDraft: Request<{
    threadId: string;
    draftName: string;
    permissions?: PermissionMode;
    comments?: string;
    connectionComments?: readonly AshtrayConnectionComment[];
    ciScope?: ManagedCiScope;
  }, { threadId: string; }>;
  reviseAshtrayDraft: Request<{
    threadId: string;
    draftName: string;
    comments: readonly AshtrayConnectionComment[];
  }, void>;
  stopAshtrayRevision: Request<{ threadId: string; }, void>;
  retryAshtrayRevisionSave: Request<{ threadId: string; }, void>;
  retryAshtraySave: Request<{ threadId: string; }, void>;
  stop: Request<{ threadId: string; }, void>;
  renameChat: Request<{ threadId: string; name: string; }, void>;
  previewChatDeletion: Request<{ readonly threadId: string; }, ChatDeletionPreview>;
  deleteChat: Request<{ readonly threadId: string; readonly forkIds: readonly string[]; }, ChatDeletionResult>;
  branchChat: Request<{ threadId: string; beforeTurnId: string; edit?: boolean; }, { threadId: string; settings?: ChatStartingSettings; }>;
  revertChat: Request<{ threadId: string; beforeTurnId: string; }, void>;
}

type AppEventListener = (event: DeepReadonly<AppEvent>) => void;

type AppBridge = {
  readonly [Method in keyof AppRequests]: (
    ...args: AppRequests[Method]["params"] extends undefined ? [] : [AppRequests[Method]["params"]]
  ) => Promise<AppRequests[Method]["response"]>;
} & { readonly subscribe: (listener: AppEventListener) => () => void; };

interface DesktopRPC {
  bun: RPCSchema<{ requests: Pick<AppRequests, keyof AppRequests> & {
    devices: Request<Action, Roster>;
    remote: Request<RemoteCall, unknown>;
  }; }>;
  webview: RPCSchema<{
    messages: { appEvent: AppEvent; framebookCommand: EditorAction; };
    requests: { confirmFramebookClose: Request<undefined, boolean>; };
  }>;
}

export type { Channel } from "#devices/types";
export type { ChatImage, ChatVideo } from "./chat-attachments";
export type { DraftTabStatus } from "./ashtray";
export type { QuotaLimit } from "./quota";
export type {
  ActivityMessage,
  AppBridge,
  AppEvent,
  AppEventListener,
  AppRequests,
  AppState,
  ApprovalRequest,
  AshtrayChat,
  AshtrayRevision,
  ChatDeletionFork, ChatDeletionPreview, ChatDeletionResult,
  ChatPage,
  ChatSummary,
  ChatTurn,
  ChatType,
  DesktopRPC,
  DraftDiscussion,
  Generation,
  JobReportProgress,
  Message,
  NewChatDefaults,
  Page,
  PermissionMode,
  ProjectFolder,
  TurnStatus,
};

export type { ChatStartingSettings, ModelOption, ModelSpeed } from "./model-speed";
