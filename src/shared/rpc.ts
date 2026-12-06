import type { ManagedCiAction, ManagedCiOptions, ManagedCiScope, ManagedCiSummary } from "./managed-ci";
import type { AshtrayCellComment, AshtrayDraft } from "./ashtray";
import type { TeleteConfigDocument, TeleteConfigFile, TeleteConfigSaveResult, TeleteDryRun } from "./telete-configuration";

export type TurnStatus = "inProgress" | "completed" | "interrupted" | "failed";

export type ChatType = "chat" | "ashtray";
export type PermissionMode = "read-only" | "ask" | "full-access";

export type NewChatDefaults = {
  type?: ChatType;
  model?: string;
  effort?: string;
  permissions?: PermissionMode;
};

export type ApprovalRequest = {
  id: string;
  kind: "command" | "file" | "network" | "terminal";
  detail: string;
  cwd?: string;
  reason?: string;
  delegated?: boolean;
};

export type AshtrayChat = {
  draft: AshtrayDraft | null;
  error?: string;
  clientId?: string;
  permissions?: PermissionMode;
  implementationClientIds?: string[];
  /** Null marks an unapproved revision. Older records omit this field. */
  approvedDraftName?: string | null;
  canRetrySave?: boolean;
};

export type AshtrayRevision = {
  draftName: string;
  revisionId?: string;
  phase: "sending" | "running" | "stopping" | "saving" | "completed" | "interrupted" | "failed";
  activity?: ActivityMessage[];
  error?: string;
  canRetrySave?: boolean;
  revisedDraft?: AshtrayDraft;
};

export type ChatSummary = {
  id: string;
  name: string | null;
  preview: string;
  updatedAt: number;
  historyMode: "legacy" | "paginated";
  model: string | null;
  reasoningEffort: string | null;
  type?: ChatType;
  approved?: boolean;
  permissions?: PermissionMode;
  projectId?: string | null;
};

export type ProjectFolder = { id: string; name: string; path: string };

export type ModelOption = {
  model: string;
  displayName: string;
  isDefault: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: string[];
};

type MessageContent = {
  id: string;
  text: string;
  clientId?: string;
};

export type ActivityMessage = MessageContent & {
  kind: "activity";
  activity: {
    label: string;
    runningLabel: string;
    status: "running" | "completed" | "failed" | "declined" | "interrupted";
  };
};

export type Message = ActivityMessage | (MessageContent & (
  { kind: "user" } | { kind: "assistant"; phase?: "commentary" | "partial_answer" | "final_answer" | null }
));

export type ChatTurn = {
  id: string;
  status: TurnStatus;
  messages: Message[];
};

export type Page<Item> = { data: Item[]; nextCursor: string | null };

export type ChatPage = Page<ChatTurn> & { chat: ChatSummary; ashtray?: AshtrayChat };

export type Generation = {
  threadId: string | null;
  /** Initial sidebar entry until the chat appears in history. */
  chat?: ChatSummary;
  turnId: string | null;
  phase: "sending" | "running" | "stopping" | "saving" | "completed" | "interrupted" | "failed" | "unknown";
  messages: Message[];
  error: string | null;
  approvals?: ApprovalRequest[];
  ashtray?: AshtrayChat;
};

export type AppState = {
  connection: "connecting" | "ready" | "offline";
  account: "unknown" | "signedOut" | "signingIn" | "signedIn";
  /** Keyed by client message ID, including sends that have no thread ID yet. */
  generations: Record<string, Generation>;
  ashtrayRevisions?: Partial<Record<string, AshtrayRevision>>;
  error: string | null;
};

export type AppEvent =
  | { type: "state"; state: AppState }
  | { type: "historyChanged"; threadId?: string }
  | { type: "chatActivity"; threadId: string; turnId: string; message: ActivityMessage }
  | { type: "projectsChanged" }
  | { type: "managedCiChanged"; summary: ManagedCiSummary }
  | { type: "teleteDryRunChanged"; run: TeleteDryRun };

type Request<Params, Response> = { params: Params; response: Response };

export type AppRequests = {
  getState: Request<undefined, AppState>;
  getNewChatDefaults: Request<undefined, NewChatDefaults>;
  setNewChatDefaults: Request<NewChatDefaults, void>;
  getAshtrayGuidelines: Request<undefined, string | null>;
  setAshtrayGuidelines: Request<{ guidelines: string }, void>;
  reconnect: Request<undefined, AppState>;
  login: Request<undefined, void>;
  cancelLogin: Request<undefined, void>;
  logout: Request<undefined, AppState>;
  listModels: Request<undefined, ModelOption[]>;
  listProjects: Request<undefined, ProjectFolder[]>;
  addProjectFolder: Request<undefined, ProjectFolder | null>;
  openChatLink: Request<{ url: string }, void>;
  listChats: Request<{ cursor?: string }, Page<ChatSummary>>;
  readChat: Request<{ threadId: string; cursor?: string }, ChatPage>;
  send: Request<{
    clientId?: string;
    threadId?: string;
    projectId?: string;
    text: string;
    model?: string;
    effort?: string;
    permissions?: PermissionMode;
    type?: ChatType;
  }, { threadId: string }>;
  respondToApproval: Request<{ id: string; decision: "accept" | "decline" }, void>;
  getManagedCiOptions: Request<{ projectId: string }, ManagedCiOptions | null>;
  listManagedCi: Request<undefined, ManagedCiSummary[]>;
  listTeleteConfigs: Request<{ projectId: string }, TeleteConfigFile[]>;
  loadTeleteConfig: Request<{ projectId: string; path: string }, TeleteConfigDocument>;
  saveTeleteConfig: Request<TeleteConfigDocument & { projectId: string }, TeleteConfigSaveResult>;
  startTeleteDryRun: Request<{ projectId: string; path: string; source: string; runId: string }, void>;
  cancelTeleteDryRun: Request<{ runId: string }, void>;
  managedCiAction: Request<{ threadId: string; clientId: string; action: ManagedCiAction; revision?: string }, void>;
  approveAshtrayDraft: Request<{
    threadId: string;
    draftName: string;
    permissions?: PermissionMode;
    comments?: string;
    ciScope?: ManagedCiScope;
  }, { threadId: string }>;
  reviseAshtrayDraft: Request<{
    threadId: string;
    draftName: string;
    comments: AshtrayCellComment[];
  }, void>;
  stopAshtrayRevision: Request<{ threadId: string }, void>;
  retryAshtrayRevisionSave: Request<{ threadId: string }, void>;
  retryAshtraySave: Request<{ threadId: string }, void>;
  stop: Request<{ threadId: string }, void>;
  renameChat: Request<{ threadId: string; name: string }, void>;
  deleteChat: Request<{ threadId: string }, void>;
  branchChat: Request<{ threadId: string; beforeTurnId: string }, { threadId: string }>;
  revertChat: Request<{ threadId: string; beforeTurnId: string }, void>;
};

export type AppEventListener = (event: AppEvent) => void;

export type AppBridge = {
  [Method in keyof AppRequests]: (
    ...args: AppRequests[Method]["params"] extends undefined ? [] : [AppRequests[Method]["params"]]
  ) => Promise<AppRequests[Method]["response"]>;
} & { subscribe(listener: AppEventListener): () => void };

// oxlint-disable-next-line typescript/no-generated-empty-object-type -- Electrobun's RPC schema uses an empty map for an unused direction.
type EmptyRpcMap = Record<never, never>;

export type DesktopRPC = {
  bun: { requests: AppRequests; messages: EmptyRpcMap };
  webview: { requests: EmptyRpcMap; messages: { appEvent: AppEvent } };
};
