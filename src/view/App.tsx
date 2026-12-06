import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, SubmitEvent } from "react";
import type { ManagedCiScope } from "../shared/managed-ci";
import type {
  AppBridge, AppState, ChatPage, ChatSummary, ChatTurn, ChatType, Generation, ModelOption, Page, PermissionMode,
  NewChatDefaults, ProjectFolder,
} from "../shared/rpc";
import { useAshtrayReview } from "./ashtray-review";
import AshtrayDraftView, { AshtrayDraftActions } from "./AshtrayDraftView";
import AshtrayGuidelinesForm from "./AshtrayGuidelinesForm";
import { ActivityRow, ActivityStatus, RevisionActivity } from "./ConversationActivity";
import { currentActivity, mergeTurns, upsertLateActivity } from "./conversation";
import type { LateActivity } from "./conversation";
import { Markdown, MarkdownPreview } from "./Markdown";
import ManagedCiView from "./ManagedCiView";
import TeleteConfigEditor from "./TeleteConfigEditor";
import { useManagedCi } from "./use-managed-ci";
import { messageFor, useFeed } from "./feed";

type IconName = "brand" | "plus" | "message" | "matrix" | "archive" | "chevron" | "more" |
  "edit" | "trash" | "restore" | "arrow-up" | "stop" | "branch" | "revert" |
  "regenerate" | "sidebar" | "close" | "account" | "alert" | "folder" | "settings";

const iconPaths: Record<IconName, ReactNode> = {
  brand: <><path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4m0-13.4L5.3 18.7"/><circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  message: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 0 1 12.5 4h.5a7 7 0 0 1 7 7z"/>,
  matrix: <><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16"/></>,
  archive: <><rect x="4" y="4" width="16" height="4" rx="1"/><path d="M5.5 8v11h13V8M10 12h4"/></>,
  folder: <path d="M4 18V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  edit: <path d="m14.5 5.5 4 4M5 19l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L5 19Z"/>,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>,
  restore: <path d="M6 9h12v11H6zM4 5h16v4H4zM9 14h6m-3-2v4"/>,
  "arrow-up": <path d="M12 19V5m-6 6 6-6 6 6"/>,
  stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>,
  branch: <><circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="6" r="2"/><path d="M7 7v10m10-9c0 4-4 6-10 6"/></>,
  revert: <path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6v3"/>,
  regenerate: <path d="M20 10a8 8 0 1 0-.9 6.2M20 4v6h-6"/>,
  sidebar: <><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 5v14"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  account: <><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/></>,
  settings: <><path d="M5 6h14M5 12h14M5 18h14"/><path d="M9 4v4m6 2v4m-6 2v4" strokeWidth="3"/></>,
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    {iconPaths[name]}
  </svg>;
}

type SelectedChat = { id: string; archived: boolean; summary?: ChatSummary; projectId?: string | null };
type ChatOptions = Omit<NewChatDefaults, "type">;
type DraftSubmission = { clientId: string; projectId?: string; pending: boolean };
type Confirmation =
  | { type: "logout" }
  | { type: "rename" | "delete"; chat: SelectedChat }
  | { type: "branch"; chat: SelectedChat; turnId: string; regenerate?: boolean }
  | { type: "revert"; chat: SelectedChat; turnId: string };

const initialState: AppState = {
  connection: "connecting", account: "unknown", generations: {}, error: null,
};
const approvalTitle = {
  command: "Allow this command?",
  file: "Allow these file changes?",
  network: "Allow network access?",
  terminal: "Send this input to the terminal?",
};
const chatTypeOptions = [
  { value: "chat", label: "Chat" },
  { value: "ashtray", label: "Ashtray draft" },
] as const;
const permissionLabels: Record<PermissionMode, string> = {
  "read-only": "Read-only",
  ask: "Ask for Approval",
  "full-access": "Full Access",
};

function isPermissionMode(value: string): value is PermissionMode {
  return Object.hasOwn(permissionLabels, value);
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function displayName(chat?: ChatSummary) {
  const name = chat?.name?.trim();
  if (name) return name;
  const preview = chat?.preview.trim();
  return preview === undefined || preview === "" ? "Untitled chat" : preview;
}

function ChatTitle({ chat }: { chat?: ChatSummary }) {
  const title = displayName(chat);
  return chat?.name?.trim() || !chat?.preview.trim() ? title : <MarkdownPreview text={title} />;
}

function newDraftKey(projectId?: string | null) {
  return projectId ? `project:${projectId}` : "";
}

function effortLabel(effort: string) {
  if (effort === "xhigh") return "Extra high";
  const words = effort.replaceAll(/[-_]/gu, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isGenerating(generation?: Generation | null) {
  return generation?.phase === "sending" || generation?.phase === "running" ||
    generation?.phase === "stopping" || generation?.phase === "saving";
}

function generationFor(state: AppState, clientId: string) {
  return Object.hasOwn(state.generations, clientId) ? state.generations[clientId] : undefined;
}

function withPending(previous: Set<string>, id: string, pending: boolean) {
  const next = new Set(previous);
  if (pending) next.add(id);
  else next.delete(id);
  return next;
}

function withChatText(previous: Map<string, string>, threadId: string, text?: string) {
  const next = new Map(previous);
  if (text) next.set(threadId, text);
  else next.delete(threadId);
  return next;
}

function AppDialog({ title, children, onCancel, busy }: {
  title: string;
  children: ReactNode;
  onCancel: () => void;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>("#dialog-value")?.focus();
  }, []);
  return <dialog className="confirm-dialog" ref={dialog} aria-labelledby="dialog-title"
    onCancel={event => {
      event.preventDefault();
      if (!busy) onCancel();
    }}>
    <div className="dialog-header">
      <h2 id="dialog-title">{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onCancel}>
        <Icon name="close" />
      </button>
    </div>
    {children}
  </dialog>;
}

function confirmationLabels(confirmation: Confirmation | null) {
  const dialogTitle = confirmation ? {
    logout: "Sign out of Codex?",
    rename: "Rename chat",
    delete: "Permanently delete chat?",
    revert: "Remove turns?",
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate in a new chat" : "Edit in a new chat",
  }[confirmation.type] : "";
  const actionLabel = confirmation ? {
    logout: "Sign out",
    rename: "Save name",
    delete: "Delete chat",
    revert: "Remove turns",
    branch: confirmation.type === "branch" && confirmation.regenerate === true ? "Regenerate" : "Send in new chat",
  }[confirmation.type] : "";
  return { dialogTitle, actionLabel };
}

const emptyFolders: ProjectFolder[] = [];

function groupProjectChats(chats: ChatSummary[], foldersById: ReadonlyMap<string, ProjectFolder>, archived: boolean) {
  const projectChats = new Map<string, ChatSummary[]>();
  const otherChats: ChatSummary[] = [];
  for (const item of chats) {
    if (!archived && item.projectId && foldersById.has(item.projectId)) {
      const group = projectChats.get(item.projectId) ?? [];
      group.push(item);
      projectChats.set(item.projectId, group);
    } else {
      otherChats.push(item);
    }
  }
  return { projectChats, otherChats };
}

function useTeleteEditors() {
  const [openId, setOpenId] = useState<string>();
  const [visited, setVisited] = useState(() => new Set<string>());
  const open = useCallback((projectId: string) => {
    setVisited(previous => new Set(previous).add(projectId));
    setOpenId(projectId);
  }, []);
  const handleClose = useCallback(() => setOpenId(undefined), []);
  return { openId, visited, open, handleClose };
}

function TeleteEditors({ folders, bridge, state, refreshPreview }: {
  folders: ProjectFolder[];
  bridge: AppBridge;
  state: ReturnType<typeof useTeleteEditors>;
  refreshPreview: () => void;
}) {
  return folders.filter(folder => state.visited.has(folder.id)).map(folder => <TeleteConfigEditor
    key={folder.id} bridge={bridge} project={folder} open={state.openId === folder.id}
    onClose={state.handleClose} refreshPreview={refreshPreview} />);
}

function ProjectActions({ folder, openTelete, newChat }: { folder: ProjectFolder; openTelete: (id: string) => void; newChat: (id: string) => void }) {
  return <div className="project-actions">
    <button type="button" className="icon-button" aria-haspopup="dialog"
      aria-label={`Telete configuration for ${folder.name}`} title="Telete configuration"
      onClick={() => openTelete(folder.id)}>
      <Icon name="settings" size={16} />
    </button>
    <button type="button" className="icon-button"
      aria-label={`New chat in ${folder.name}`} title={`New chat in ${folder.path}`}
      onClick={() => newChat(folder.id)}>
      <Icon name="plus" size={16} />
    </button>
  </div>;
}

export default function App({ bridge }: { bridge: AppBridge }) {
  const [appState, setAppState] = useState<AppState>(initialState);
  const latestApp = useRef(initialState);
  const setApp = useCallback((state: AppState) => {
    latestApp.current = state;
    setAppState(state);
  }, []);
  const [revision, setRevision] = useState(0);
  const [chatRevision, setChatRevision] = useState(0);
  const [projectRevision, setProjectRevision] = useState(0);
  const [lateActivity, setLateActivity] = useState<LateActivity>(() => new Map());
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<SelectedChat | null>(null);
  const [newChatDefaults, setNewChatDefaults] = useState<NewChatDefaults | null>(null);
  const [defaultsError, setDefaultsError] = useState<string | null>(null);
  const [defaultsRetry, setDefaultsRetry] = useState(0);
  const [recoveredOptions, setRecoveredOptions] = useState<NewChatDefaults>();
  const [newProjectId, setNewProjectId] = useState<string>();
  const [drafts, setDrafts] = useState<Partial<Record<string, string>>>({});
  const [approvalComments, setApprovalComments] = useState(() => new Map<string, string>());
  const [chatOptions, setChatOptions] = useState(new Map<string, ChatOptions>());
  const [modelCatalog, setModelCatalog] = useState<ModelOption[] | "loading" | "failed">("loading");
  const [modelRetry, setModelRetry] = useState(0);
  const [draftSubmission, setDraftSubmission] = useState<DraftSubmission | null>(null);
  const [sendingThreads, setSendingThreads] = useState(() => new Set<string>());
  const [stoppingThreads, setStoppingThreads] = useState(() => new Set<string>());
  const [responseErrors, setResponseErrors] = useState(() => new Map<string, string>());
  const setResponseError = useCallback((threadId: string, error?: string) => {
    setResponseErrors(previous => withChatText(previous, threadId, error));
  }, []);
  const [answeringApprovals, setAnsweringApprovals] = useState(() => new Set<string>());
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [dialogValue, setDialogValue] = useState("");
  const [editingGuidelines, setEditingGuidelines] = useState(false);
  const telete = useTeleteEditors();
  const [savingGuidelines, setSavingGuidelines] = useState(false);
  const closeGuidelines = useCallback(() => setEditingGuidelines(false), []);
  const [showMenu, setShowMenu] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [following, setFollowing] = useState(true);
  const actions = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollToBottom = useRef(true);
  const earlierPosition = useRef<{ top: number; height: number } | null>(null);
  const actionInFlight = useRef(false);
  const currentSelection = useRef("");
  const currentDraftSubmission = useRef<string | null>(null);
  const defaultsWrite = useRef(0);
  const ready = appState.connection === "ready";
  const signedIn = appState.account === "signedIn";
  const online = appState.connection !== "offline";
  const signingIn = appState.account === "signingIn";
  const generations = Object.values(appState.generations);

  useEffect(() => {
    let active = true;
    let receivedState = false;
    const unsubscribe = bridge.subscribe(event => {
      if (!active) return;
      if (event.type === "state") {
        receivedState = true;
        setApp(event.state);
      } else if (event.type === "projectsChanged") {
        setProjectRevision(value => value + 1);
      } else if (event.type === "historyChanged") {
        setRevision(value => value + 1);
        if (!event.threadId || event.threadId === currentSelection.current) {
          setChatRevision(value => value + 1);
        }
      } else if (event.type === "chatActivity" && event.threadId === currentSelection.current) {
        setLateActivity(previous => upsertLateActivity(previous, event.turnId, event.message));
      }
    });
    void bridge.getState().then(state => {
      if (active && !receivedState) setApp(state);
    }, (error: unknown) => {
      if (active && !receivedState) setApp({ ...initialState, connection: "offline", error: messageFor(error) });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge, setApp]);

  useEffect(() => {
    let active = true;
    void bridge.getNewChatDefaults().then(defaults => {
      if (!active) return;
      setNewChatDefaults(defaults);
      setDefaultsError(null);
    }, (error: unknown) => {
      if (active) setDefaultsError(`Could not load new chat settings. ${messageFor(error)}`);
    });
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry starts a new bridge request.
  }, [bridge, defaultsRetry]);

  useEffect(() => {
    let active = true;
    if (ready && signedIn) {
      // oxlint-disable-next-line react/set-state-in-effect -- Clear the stale model list before requesting the current account's models.
      setModelCatalog("loading");
      void bridge.listModels().then(models => {
        if (active) setModelCatalog(models);
      }, () => {
        if (active) setModelCatalog("failed");
      });
    }
    return () => { active = false; };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry requests the catalog again for this account.
  }, [bridge, modelRetry, ready, signedIn]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- A bridge sign-out invalidates this account's temporary chat options.
    if (appState.account === "signedOut") setChatOptions(new Map());
  }, [appState.account]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const { target } = event;
      if (!(target instanceof Node && actions.current?.contains(target) === true)) setShowMenu(false);
    }
    function onEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setShowMenu(false);
    }
    if (showMenu) {
      document.addEventListener("pointerdown", onPointerDown);
      document.addEventListener("keydown", onEscape);
    }
    return () => {
      if (!showMenu) return;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onEscape);
    };
  }, [showMenu]);

  const readHistory = useCallback((cursor?: string) => bridge.listChats({ archived, cursor }), [archived, bridge]);
  const readProjects = useCallback(() => bridge.listProjects(), [bridge]);
  const selectedId = selected?.id;
  const readChat = useCallback(async (cursor?: string) => {
    if (selectedId === undefined) {
      throw new Error("Select a chat before reading it.");
    }
    return bridge.readChat({ threadId: selectedId, cursor });
  }, [bridge, selectedId]);
  const history = useFeed<Page<ChatSummary>>(archived ? "archived" : "current", ready, revision, readHistory);
  const projects = useFeed<ProjectFolder[]>("projects", ready, projectRevision, readProjects);
  const chat = useFeed<ChatPage>(selectedId ?? null, ready, chatRevision, readChat);
  const listedChats = new Map(history.pages.flatMap(page => page.data).map(item => [item.id, item]));
  const pendingChats = archived ? [] : generations.flatMap(({ chat: pendingChat }) =>
    pendingChat && !listedChats.has(pendingChat.id) ? [pendingChat] : []);
  const chats = [...pendingChats, ...listedChats.values()];
  const folders = projects.pages.at(0) ?? emptyFolders;
  const foldersById = new Map(folders.map(folder => [folder.id, folder]));
  const { projectChats, otherChats } = groupProjectChats(chats, foldersById, archived);
  const draftGeneration = draftSubmission ? generationFor(appState, draftSubmission.clientId) ?? null : null;
  const live = selectedId ? generations.find(generation => generation.threadId === selectedId) ?? null : draftGeneration;
  const page = chat.pages.at(0);
  const activeChat = page?.chat ?? (selectedId ? listedChats.get(selectedId) ?? selected.summary ?? live?.chat : undefined);
  const projectId = selected ? (activeChat ? activeChat.projectId : selected.projectId) : newProjectId;
  const project = projectId ? foldersById.get(projectId) : undefined;
  const draftKey = selectedId ?? newDraftKey(newProjectId);
  const sendingDraft = Boolean(draftSubmission?.pending);
  const saving = live?.phase === "saving";
  const generating = isGenerating(live) || (selectedId ? sendingThreads.has(selectedId) : sendingDraft);
  const stopping = Boolean(live?.threadId && stoppingThreads.has(live.threadId));
  const stopThreadId = isGenerating(live) && !saving ? live?.threadId : null;
  const ashtray = live?.ashtray ?? page?.ashtray;
  const implementationId = ashtray?.implementationClientIds?.at(-1);
  const review = useAshtrayReview({
    bridge, revisions: appState.ashtrayRevisions, threadId: selectedId, savedDraft: page?.ashtray?.draft,
    liveDraft: live?.ashtray?.draft, canReview: Boolean(selected && !selected.archived && !implementationId),
    ready: ready && signedIn, busy: busy || generating || live?.phase === "unknown", reportError: setResponseError,
  });
  const ashtrayDraft = review.draft;
  const anyGenerating = generations.some(generation => isGenerating(generation)) ||
    sendingThreads.size > 0 || Boolean(draftSubmission?.pending) || review.anyRevising;
  const newOptions = recoveredOptions ?? newChatDefaults;
  const newChatType: ChatType = newOptions?.type ?? "chat";
  const isAshtray = Boolean(ashtray) || (selected ? activeChat?.type === "ashtray" : newChatType === "ashtray");
  const chatTitle = selected ? displayName(activeChat) : archived ? "Archived chats" : isAshtray ? "New Ashtray draft" : "New chat";
  const turns = mergeTurns(chat.pages, live, lateActivity);
  const activityLabel = currentActivity({ live, generating, ashtray: isAshtray,
    implementing: Boolean(ashtrayDraft), review: review.controls });
  const historyCursor = history.pages.at(-1)?.nextCursor;
  const chatCursor = chat.pages.at(-1)?.nextCursor;
  const isArchiveLanding = archived && !selected;
  const isNewChat = !selected && !draftSubmission && !isArchiveLanding;
  const isTranscript = !isNewChat && !isArchiveLanding;
  const canCompose = ready && signedIn && selected?.archived !== true && !isArchiveLanding &&
    !ashtrayDraft && ashtray?.canRetrySave !== true && (selected ? Boolean(activeChat) : newChatDefaults !== null);
  const implementationTurn = implementationId
    ? turns.find(turn => turn.messages.some(message => message.clientId === implementationId))
    : undefined;
  const inheritedPermissions = ashtray?.permissions ?? "read-only";
  const needsWriteAccess = inheritedPermissions === "read-only";
  const implementationComplete = implementationTurn?.status === "completed" && !needsWriteAccess;
  const canChooseAshtrayAccess = ready && signedIn && !busy && !generating &&
    live?.phase !== "unknown" && implementationTurn?.status !== "inProgress" && !implementationComplete &&
    !review.revising && review.draftCanSubmit;
  const unreachableChat = live?.phase === "unknown" && Boolean(selectedId && chat.error);
  const draft = drafts[draftKey] ?? "";
  const models = Array.isArray(modelCatalog) ? modelCatalog : [];
  const catalogReady = Array.isArray(modelCatalog);
  const defaultModel = models.find(model => model.isDefault)?.model;
  const currentModel = activeChat?.model ?? "";
  const options = selectedId ? chatOptions.get(selectedId) : undefined;
  const preferredModel = newOptions?.model;
  const usePreferredModel = !catalogReady || models.some(model => model.model === preferredModel);
  const pendingModel = options?.model;
  const modelOverride = pendingModel !== currentModel &&
    (!catalogReady || models.some(model => model.model === pendingModel)) ? pendingModel : undefined;
  const modelValue = selectedId
    ? modelOverride ?? currentModel
    : (usePreferredModel ? preferredModel : undefined) ?? defaultModel ?? "";
  const selectedModel = models.find(model => model.model === modelValue);
  const efforts = selectedModel?.supportedReasoningEfforts ?? [];
  const pendingEffort = !pendingModel || pendingModel === modelValue ? options?.effort : undefined;
  const savedEffort = selectedId
    ? pendingEffort ?? (modelOverride ? undefined : activeChat?.reasoningEffort)
    : (!preferredModel || usePreferredModel ? newOptions?.effort : undefined);
  const canUseSavedEffort = selectedModel ? efforts.includes(savedEffort ?? "") : !catalogReady || Boolean(selectedId);
  const effortValue = (canUseSavedEffort ? savedEffort : undefined) ?? selectedModel?.defaultReasoningEffort ?? "";
  const unlistedModel = selectedId && catalogReady ? currentModel : modelValue;
  const permissionValue = (selectedId
    ? options?.permissions ?? ashtray?.permissions ?? activeChat?.permissions
    : newOptions?.permissions) ?? "read-only";
  const canApproveAshtray = canChooseAshtrayAccess && permissionValue !== "read-only";
  const ci = useManagedCi(bridge, ready, selectedId, projectId,
    selected?.archived !== true && !implementationComplete ? ashtrayDraft?.name : undefined);
  const approvalGeneration = (live?.approvals?.length ?? 0) > 0 ? live :
    generations.find(generation => (generation.approvals?.length ?? 0) > 0);
  const approval = approvalGeneration?.approvals?.[0];

  const setOptions = useCallback((key: string, value?: ChatOptions) => {
    setChatOptions(previous => {
      const next = new Map(previous);
      if (value?.model || value?.effort || value?.permissions) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }, []);

  const openChatLink = useCallback((url: string) => {
    void bridge.openChatLink({ url }).catch((error: unknown) => setActionError(messageFor(error)));
  }, [bridge]);

  function saveNewChatDefaults(defaults: NewChatDefaults) {
    setNewChatDefaults(defaults);
    setDefaultsError(null);
    defaultsWrite.current += 1;
    const write = defaultsWrite.current;
    void bridge.setNewChatDefaults(defaults).catch((error: unknown) => {
      if (write === defaultsWrite.current) setDefaultsError(`Could not save new chat settings. ${messageFor(error)}`);
    });
  }

  function updateChatSettings(changes: NewChatDefaults) {
    if (selectedId) {
      setOptions(selectedId, { ...options, ...changes });
    } else if (recoveredOptions) {
      setRecoveredOptions({ ...recoveredOptions, ...changes });
    } else if (newChatDefaults) {
      saveNewChatDefaults({ ...newChatDefaults, ...changes });
    }
  }

  // oxlint-disable-next-line react-perf/jsx-no-new-function-as-prop -- Apply the change to the options for the currently rendered chat.
  function choosePermissions(value: string) {
    if (isPermissionMode(value)) updateChatSettings({ permissions: value });
  }

  useEffect(() => {
    if (selectedId && pendingModel && pendingModel === currentModel) {
      // oxlint-disable-next-line react/set-state-in-effect -- The saved chat model now includes the pending option.
      setOptions(selectedId, { ...options, model: undefined });
    }
  }, [currentModel, options, pendingModel, selectedId, setOptions]);

  useEffect(() => {
    const el = composer.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Remeasure after replacing or resizing the composer.
  }, [draft, draftKey, canCompose]);

  useEffect(() => {
    const el = transcript.current;
    if (!el) return;
    const earlier = earlierPosition.current;
    if (earlier && !chat.busy) {
      el.scrollTop = earlier.top + el.scrollHeight - earlier.height;
      earlierPosition.current = null;
    } else if (!earlier && scrollToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Restore scrolling after changes to the rendered transcript.
  }, [activityLabel, chat.busy, chat.pages, lateActivity, live, review.controls.revision, selectedId, sendingDraft]);

  const selectChat = useCallback((next: SelectedChat | null, nextProjectId?: string, recovery?: NewChatDefaults) => {
    currentSelection.current = next?.id ?? newDraftKey(nextProjectId);
    currentDraftSubmission.current = null;
    scrollToBottom.current = true;
    earlierPosition.current = null;
    setLateActivity(new Map());
    setFollowing(true);
    setSelected(next);
    setNewProjectId(nextProjectId);
    setRecoveredOptions(recovery);
    setDraftSubmission(null);
    setShowMenu(false);
    setSidebarOpen(false);
    setActionError(null);
  }, []);

  useEffect(() => {
    const threadId = draftGeneration?.threadId;
    if (threadId && draftSubmission && currentDraftSubmission.current === draftSubmission.clientId) {
      selectChat({ id: threadId, archived: false, summary: draftGeneration.chat, projectId: draftSubmission.projectId });
    }
  }, [draftGeneration, draftSubmission, selectChat]);

  const newChat = useCallback((folderId?: string, recovery?: NewChatDefaults) => {
    setArchived(false);
    selectChat(null, folderId, recovery);
    requestAnimationFrame(() => composer.current?.focus());
  }, [selectChat]);

  function changeHistory(value: boolean) {
    if (archived === value) return;
    setArchived(value);
    selectChat(null);
  }

  function setDraft(key: string, text: string) {
    setDrafts(previous => ({ ...previous, [key]: text }));
  }

  const setApprovalComment = useCallback((threadId: string, comments?: string) => {
    setApprovalComments(previous => withChatText(previous, threadId, comments));
  }, []);

  function refresh(threadId?: string) {
    setRevision(value => value + 1);
    if (!threadId || threadId === currentSelection.current) setChatRevision(value => value + 1);
  }

  async function run(task: () => Promise<void>, inDialog = false) {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    (inDialog ? setDialogError : setActionError)(null);
    try {
      await task();
    } catch (error) {
      (inDialog ? setDialogError : setActionError)(messageFor(error));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  function addProjectFolder() {
    void run(async () => {
      if (await bridge.addProjectFolder()) await projects.load();
    });
  }

  // oxlint-disable-next-line react-perf/jsx-no-new-function-as-prop -- Approve the draft and permissions from the current render.
  async function approveAshtrayDraft(threadId: string, ciScope?: ManagedCiScope) {
    if (!canApproveAshtray || !ashtrayDraft) return;
    const comments = approvalComments.get(threadId);
    scrollToBottom.current = true;
    setFollowing(true);
    setResponseError(threadId);
    setSendingThreads(previous => withPending(previous, threadId, true));
    try {
      await bridge.approveAshtrayDraft({
        threadId, draftName: ashtrayDraft.name, permissions: permissionValue, ciScope,
        ...(comments?.trim() ? { comments } : {}),
      });
      setApprovalComment(threadId);
      refresh(threadId);
    } catch (error) {
      setResponseError(threadId, messageFor(error));
      if (ciScope) ci.refreshPreview();
    } finally {
      setSendingThreads(previous => withPending(previous, threadId, false));
    }
  }

  function submitMessage(event?: SubmitEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = draft;
    if (!text.trim() || !canCompose || generating || busy || unreachableChat) return;
    const from = selected;
    const model = from ? modelOverride : modelValue;
    const effort = !from || selectedModel ? effortValue : pendingEffort;
    const settings = {
      model: model === "" ? undefined : model,
      effort: effort === "" ? undefined : effort,
      permissions: permissionValue,
    };
    setShowMenu(false);
    scrollToBottom.current = true;
    setFollowing(true);
    void sendMessage({
      threadId: from?.id, text,
      ...(!from && newChatType === "ashtray" ? { type: newChatType } : {}),
      ...(!from && newProjectId ? { projectId: newProjectId } : {}),
      ...settings,
    }, draftKey);
  }

  async function sendMessage(params: Parameters<AppBridge["send"]>[0], key: string) {
    const { threadId, projectId: folderId, text, model, effort, permissions } = params;
    const clientId = crypto.getRandomValues(new Uint32Array(4)).join("-");
    const submission = { clientId, projectId: folderId, pending: true };
    setActionError(null);
    if (threadId) {
      setResponseError(threadId);
      setSendingThreads(previous => withPending(previous, threadId, true));
    } else {
      currentDraftSubmission.current = clientId;
      setDraftSubmission(submission);
    }
    setDrafts(previous => previous[key] === text ? { ...previous, [key]: "" } : previous);
    try {
      const result = await bridge.send({ ...params, clientId });
      if (!threadId && currentDraftSubmission.current === clientId) {
        selectChat({
          id: result.threadId, archived: false, projectId: folderId,
          summary: generationFor(latestApp.current, clientId)?.chat,
        });
      }
      refresh(result.threadId);
    } catch (error) {
      const generation = generationFor(latestApp.current, clientId);
      const targetId = generation?.threadId ?? threadId;
      const targetKey = targetId ?? key;
      const message = messageFor(error);
      setDrafts(previous => previous[targetKey] ? previous : { ...previous, [targetKey]: text });
      if (targetId) {
        if (!threadId) {
          setOptions(targetId, { model, effort, permissions });
          if (currentDraftSubmission.current === clientId) {
            selectChat({ id: targetId, archived: false, summary: generation?.chat, projectId: folderId });
          }
        }
        if (!generation?.error) setResponseError(targetId, message);
      } else if (currentDraftSubmission.current === clientId) {
        setDraftSubmission(generation ? { ...submission, pending: false } : null);
        if (!generation) currentDraftSubmission.current = null;
        if (!generation?.error) setActionError(message);
      }
    } finally {
      if (threadId) setSendingThreads(previous => withPending(previous, threadId, false));
    }
  }

  function composerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitMessage();
    }
  }

  function openConfirmation(next: Confirmation, value = "") {
    setShowMenu(false);
    setDialogError(null);
    setDialogValue(value);
    setConfirmation(next);
  }

  const closeConfirmation = useCallback(() => {
    setDialogValue("");
    setDialogError(null);
    setConfirmation(null);
  }, []);

  function submitConfirmation(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmation || busy) return;
    const choice = confirmation;
    const value = dialogValue.trim();
    if ((choice.type === "rename" || choice.type === "branch") && !value) return;

    void run(async () => {
      switch (choice.type) {
        case "logout":
          setApp(await bridge.logout());
          break;
        case "rename":
          await bridge.renameChat({ threadId: choice.chat.id, name: value });
          break;
        case "delete":
          await bridge.deleteChat({ threadId: choice.chat.id });
          if (currentSelection.current === choice.chat.id) selectChat(null);
          setDraft(choice.chat.id, "");
          setApprovalComment(choice.chat.id);
          review.clearComments(choice.chat.id);
          setOptions(choice.chat.id);
          setResponseError(choice.chat.id);
          break;
        case "revert":
          await bridge.revertChat({ threadId: choice.chat.id, beforeTurnId: choice.turnId });
          break;
        case "branch": {
          const branchModel = modelOverride || pendingEffort ? selectedModel : undefined;
          const branchOptions: ChatOptions = {
            model: branchModel?.model,
            effort: branchModel && effortValue !== "" ? effortValue : undefined,
            permissions: "read-only",
          };
          const result = await bridge.branchChat({ threadId: choice.chat.id, beforeTurnId: choice.turnId });
          setArchived(false);
          selectChat({ id: result.threadId, archived: false, projectId });
          setOptions(result.threadId, branchOptions);
          closeConfirmation();
          void sendMessage({ threadId: result.threadId, text: dialogValue, ...branchOptions }, result.threadId);
          refresh(result.threadId);
          return;
        }
        // No default
      }
      closeConfirmation();
      refresh(choice.type === "logout" ? undefined : choice.chat.id);
    }, true);
  }

  function toggleArchive() {
    if (!selected || !ready || busy || generating) return;
    const target = selected;
    setShowMenu(false);
    void run(async () => {
      await (target.archived ? bridge.restoreChat({ threadId: target.id }) : bridge.archiveChat({ threadId: target.id }));
      if (currentSelection.current === target.id) {
        setArchived(!target.archived);
        selectChat({ ...target, archived: !target.archived });
      }
      refresh(target.id);
    });
  }

  function accountAction() {
    if (appState.connection === "offline") {
      void run(async () => {
        setApp(await bridge.reconnect());
        refresh();
      });
    } else if (ready && appState.account === "signedIn") {
      openConfirmation({ type: "logout" });
    } else if (ready) {
      void run(() => signingIn ? bridge.cancelLogin() : bridge.login());
    }
  }

  const stopResponse = useCallback(async (threadId: string) => {
    if (stoppingThreads.has(threadId)) return;
    setStoppingThreads(previous => withPending(previous, threadId, true));
    setResponseError(threadId);
    try {
      await bridge.stop({ threadId });
    } catch (error) {
      setResponseError(threadId, messageFor(error));
    } finally {
      setStoppingThreads(previous => withPending(previous, threadId, false));
    }
  }, [bridge, setResponseError, stoppingThreads]);

  function jumpToLatest() {
    scrollToBottom.current = true;
    setFollowing(true);
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }

  function loadOlder() {
    const el = transcript.current;
    if (!chatCursor || chat.busy || !el) return;
    earlierPosition.current = { height: el.scrollHeight, top: el.scrollTop };
    void chat.load(chatCursor);
  }

  async function respondToApproval(id: string, decision: "accept" | "decline") {
    const threadId = approvalGeneration?.threadId;
    setAnsweringApprovals(previous => withPending(previous, id, true));
    if (threadId) setResponseError(threadId);
    else setActionError(null);
    try {
      await bridge.respondToApproval({ id, decision });
    } catch (error) {
      if (threadId) setResponseError(threadId, messageFor(error));
      else setActionError(messageFor(error));
    } finally {
      setAnsweringApprovals(previous => withPending(previous, id, false));
    }
  }

  const statusText = appState.connection === "connecting" ? "Connecting" :
    online ? (appState.account === "signedIn" ? "Connected" : signingIn ? "Cancel sign-in" : "Sign in with ChatGPT") : "Reconnect";
  const { dialogTitle, actionLabel } = confirmationLabels(confirmation);
  const shouldSignIn = !canCompose && ready && !signedIn;
  const showComposer = !ashtrayDraft && !isArchiveLanding && selected?.archived !== true &&
    ashtray?.canRetrySave !== true && (!isAshtray || !selectedId || Boolean(ashtray));
  const showChatSettings = showComposer && !shouldSignIn && (Boolean(projectId) || isNewChat || canCompose);
  const textRequired = confirmation?.type === "rename" || confirmation?.type === "branch";
  const destructive = confirmation?.type === "delete" || confirmation?.type === "revert";
  const responseError = selectedId ? responseErrors.get(selectedId) : undefined;
  const blockingNotice = actionError ?? responseError ?? appState.error;
  const savedChat = Boolean(activeChat);
  const approvalThreadId = approvalGeneration?.threadId;
  const approvalChat = approvalThreadId && approvalThreadId !== selectedId
    ? chats.find(item => item.id === approvalThreadId)
    : undefined;
  const approvalBusy = Boolean(approval && answeringApprovals.has(approval.id)) ||
    approvalGeneration?.phase === "stopping" || Boolean(approvalThreadId && stoppingThreads.has(approvalThreadId));

  function renderChatLinks(items: ChatSummary[]) {
    if (items.length === 0) return null;
    return <ul>
      {items.map(item => {
        const title = displayName(item);
        const date = item.updatedAt > 0 ? new Date(item.updatedAt * 1000) : null;
        const validDate = date && Number.isFinite(date.getTime()) ? date : null;
        return <li key={item.id}>
          <button type="button" aria-current={item.id === selectedId ? "true" : undefined}
            className="chat-link" title={title}
            onClick={() => selectChat({ id: item.id, archived, summary: item })}>
            <Icon name={item.type === "ashtray" ? "matrix" : archived ? "archive" : "message"} size={17} />
            <span className="chat-link-title"><ChatTitle chat={item} /></span>
            {ci.attention.has(item.id) && <span className="chat-ci-attention ci-attention" title="CI needs attention">
              <Icon name="alert" size={14} />
              <span className="visually-hidden">CI needs attention</span>
            </span>}
            {validDate && <time dateTime={validDate.toISOString()} title={fullDate.format(validDate)}>
              {shortDate.format(validDate)}
            </time>}
          </button>
        </li>;
      })}
    </ul>;
  }

  const renderTurn = (turn: ChatTurn) => {
    const canChangeTurn = !isAshtray && selected !== null && savedChat && !selected.archived && ready &&
      !generating && !busy && turn.status !== "inProgress" && turn.id !== "starting";
    const revertible = canChangeTurn && activeChat?.historyMode === "paginated";
    const editable = canChangeTurn && canCompose;
    const hasResponse = turn.messages.some(message => message.kind === "assistant");
    return <article className="turn" key={turn.id} aria-label="Conversation turn">
      {turn.messages.map(message => message.kind === "activity"
        ? <ActivityRow key={message.id} message={message} />
        : message.kind === "user" ? <div key={message.id} className="message message-user">
          <div className="user-content">
            <div className="message-role">You</div>
            <Markdown className="message-text user-bubble" text={message.text} openLink={openChatLink} lineBreaks />
            {(editable || revertible) && <div className="message-actions">
              {editable && <button type="button" className="icon-button" aria-label="Edit message in a new chat"
                title="Edit message in a new chat"
                onClick={() => openConfirmation({ type: "branch", chat: selected, turnId: turn.id }, message.text)}>
                <Icon name="branch" size={16} />
              </button>}
              {editable && hasResponse && <button type="button" className="icon-button"
                aria-label="Regenerate reply in a new chat" title="Regenerate reply in a new chat"
                onClick={() => openConfirmation({
                  type: "branch", chat: selected, turnId: turn.id, regenerate: true,
                }, message.text)}>
                <Icon name="regenerate" size={16} />
              </button>}
              {revertible && <button type="button" className="icon-button" aria-label="Remove this turn and later turns"
                title="Remove this turn and later turns" onClick={() => openConfirmation({
                  type: "revert", chat: selected, turnId: turn.id,
                })}>
                <Icon name="revert" size={16} />
              </button>}
            </div>}
          </div>
        </div>
        : <div key={message.id} className="message message-assistant">
          <span className="assistant-mark"><Icon name="brand" size={17} /></span>
          <div className="assistant-content">
            <div className="message-role">Codex</div>
            <Markdown className="message-text" text={message.text} openLink={openChatLink} />
          </div>
        </div>)}
      {turn.status === "interrupted" && <p className="turn-state">Response stopped</p>}
      {turn.status === "failed" && <p className="turn-state">Response incomplete</p>}
    </article>;
  };

  function renderTranscriptTurns() {
    const entries = turns.map(turn => renderTurn(turn));
    const displayedRevision = review.controls.revision;
    if (ashtrayDraft && displayedRevision) {
      const revisionBefore = turns.findIndex(turn => turn.messages.some(message =>
        Boolean(message.clientId && ashtray?.implementationClientIds?.includes(message.clientId))));
      entries.splice(revisionBefore === -1 ? entries.length : revisionBefore, 0,
        <RevisionActivity key={`revision:${displayedRevision.revisionId ?? displayedRevision.draftName}`} revision={displayedRevision} />);
    }
    return entries;
  }

  return <div className="app-shell">
    {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close history" onClick={() => setSidebarOpen(false)} />}
    <aside className={`sidebar${sidebarOpen ? " sidebar-open" : ""}`} aria-label="Chat history">
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-mark"><Icon name="brand" size={20} /></span>
          <span>Principia</span>
        </div>
        <button className="new-chat-button" type="button" onClick={() => newChat()}>
          <Icon name="plus" size={19} />
          <span>New chat</span>
        </button>
      </div>

      <div className="history-heading">
        <h2>History</h2>
        <div className="history-modes" aria-label="History filter">
          <button type="button" aria-pressed={!archived} onClick={() => changeHistory(false)}>Recent</button>
          <button type="button" aria-pressed={archived} onClick={() => changeHistory(true)}>Archived</button>
        </div>
      </div>

      <div className="history-list" aria-busy={history.busy}>
        {!archived && <section className="projects" aria-labelledby="projects-heading" aria-busy={projects.busy}>
          <div className="projects-heading">
            <h2 id="projects-heading">Projects</h2>
            <button type="button" className="project-add text-button" aria-label="Add project folder"
              onClick={addProjectFolder} disabled={!ready || busy}>
              <Icon name="plus" size={14} />Add folder
            </button>
          </div>
          {folders.map(folder => <section className="project-group" key={folder.id} aria-label={folder.name}>
            <div className={`project-heading${folder.id === projectId ? " active-project" : ""}`}>
              <span className="project-name" title={folder.path}><Icon name="folder" size={17} /><span>{folder.name}</span></span>
              <ProjectActions folder={folder} openTelete={telete.open} newChat={newChat} />
            </div>
            {renderChatLinks(projectChats.get(folder.id) ?? [])}
          </section>)}
          {projects.error && <div className="sidebar-note" role="alert">
            <p>{projects.error}</p>
            <button type="button" className="text-button" onClick={() => { void projects.load(); }}>Retry loading projects</button>
          </div>}
        </section>}
        {renderChatLinks(otherChats)}
        {history.busy && chats.length === 0 && <output className="sidebar-note loading-chats">Loading chats…</output>}
        {ready && !history.busy && !history.error && chats.length === 0 &&
          <p className="sidebar-note">{archived ? "No archived chats" : "No saved chats"}</p>}
        {history.error && <div className="sidebar-note" role="alert">
          <p>{history.error}</p>
          <button type="button" className="text-button" onClick={() => { void history.load(); }}>Retry</button>
        </div>}
        {historyCursor && <button className="load-history text-button" type="button" disabled={history.busy || !ready}
          onClick={() => { void history.load(historyCursor); }}>{history.busy ? "Loading…" : "Load more chats"}</button>}
      </div>

      <div className="sidebar-footer">
        <button type="button" className="chat-link sidebar-guidelines" aria-haspopup="dialog"
          onClick={() => setEditingGuidelines(true)}>
          <Icon name="matrix" size={17} />Ashtray guidelines
        </button>
        <button className="account-button" type="button" onClick={accountAction}
          aria-label={appState.account === "signedIn" && online ? "Codex account" : statusText}
          disabled={appState.connection === "connecting" || busy || (ready && anyGenerating)}>
          <span className="account-icon"><Icon name="account" size={17} /></span>
          <span className="account-label"><strong>Codex</strong>
            <span><i className={`status-dot ${ready && appState.account === "signedIn" ? "connected" : ""}`} />{statusText}</span>
          </span>
          <Icon name="chevron" size={15} />
        </button>
      </div>
    </aside>

    <main className="workspace">
      <header className="workspace-header">
        <div className="workspace-header-main">
          <button type="button" className="icon-button sidebar-toggle" aria-label="Show history"
            aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(value => !value)}>
            <Icon name="sidebar" />
          </button>
          <div className="workspace-heading">
            {selected && <Icon name={isAshtray ? "matrix" : selected.archived ? "archive" : "message"} size={17} />}
            <span title={chatTitle}>{selected ? <ChatTitle chat={activeChat} /> : chatTitle}</span>
            {selected?.archived === true && <small>Archived</small>}
            {selected?.archived === true && project && <span className="archived-project" title={project.path}>{project.name}</span>}
          </div>
          {selected && savedChat && <div className="chat-actions" ref={actions}>
            <button type="button" className="icon-button" aria-label="Chat actions" aria-expanded={showMenu}
              onClick={() => setShowMenu(value => !value)} disabled={!ready || busy || generating || review.revising}>
              <Icon name="more" />
            </button>
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- This popover groups action buttons outside a form. */}
            {showMenu && <div className="popover" role="group" aria-label="Chat actions">
              {!selected.archived && <button type="button"
                onClick={() => openConfirmation({ type: "rename", chat: selected }, activeChat?.name ?? displayName(activeChat))}>
                <Icon name="edit" size={16} />Rename chat
              </button>}
              <button type="button" onClick={toggleArchive}>
                <Icon name={selected.archived ? "restore" : "archive"} size={16} />
                {selected.archived ? "Restore chat" : "Archive chat"}
              </button>
              <button type="button" className="destructive-action" onClick={() => openConfirmation({ type: "delete", chat: selected })}>
                <Icon name="trash" size={16} />Delete chat
              </button>
            </div>}
          </div>}
        </div>
        {showChatSettings && <div className="chat-settings">
          {projectId && <span className="chat-project" title={project?.path}>
            <Icon name="folder" size={15} />
            <span>{project && <span className="visually-hidden">Project folder </span>}{project?.name ?? "Project folder"}</span>
          </span>}
          {isNewChat && <fieldset className="chat-type" disabled={busy || sendingDraft || newChatDefaults === null}>
            <legend className="visually-hidden">Chat type</legend>
            {chatTypeOptions.map(({ value, label }) => <label key={value}>
              <input type="radio" name="chat-type" className="visually-hidden" value={value}
                checked={newChatType === value} onChange={() => updateChatSettings({ type: value })} />
              <span>{label}</span>
            </label>)}
          </fieldset>}
          {canCompose && <>
            {modelCatalog === "failed"
              ? <button type="button" className="text-button" disabled={busy || generating}
                onClick={() => setModelRetry(value => value + 1)}>Retry loading models</button>
              : <select className="settings-picker" aria-label="Model" value={modelValue}
                disabled={busy || generating || models.length === 0} onChange={event => {
                  const model = event.target.value;
                  const compatibleEffort = models.find(option => option.model === model)
                    ?.supportedReasoningEfforts.includes(effortValue);
                  updateChatSettings({
                    model: selectedId && model === currentModel ? undefined : model,
                    effort: compatibleEffort === true ? effortValue : undefined,
                  });
                }}>
                {!models.some(model => model.model === unlistedModel) && <option value={unlistedModel}>
                  {unlistedModel === "" ? (modelCatalog === "loading" ? "Loading models…" : selectedId ? "Chat model" : "Codex default") : unlistedModel}
                </option>}
                {models.map(model => <option key={model.model} value={model.model}>{model.displayName}</option>)}
              </select>}
            <select className="settings-picker" aria-label="Reasoning effort" title="Reasoning effort" value={effortValue}
              disabled={busy || generating || efforts.length === 0}
              onChange={event => updateChatSettings({ effort: event.target.value })}>
              {!efforts.includes(effortValue) &&
                <option value={effortValue}>{effortValue ? effortLabel(effortValue) : "Reasoning effort"}</option>}
              {efforts.map(effort => <option key={effort} value={effort}>{effortLabel(effort)}</option>)}
            </select>
            <select className="settings-picker" aria-label="Permissions" title="Permissions" value={permissionValue}
              disabled={busy || generating}
              onChange={event => choosePermissions(event.currentTarget.value)}>
              {Object.entries(permissionLabels).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </>}
        </div>}
      </header>

      {blockingNotice && <div className="workspace-notice" role="alert">
        <Icon name="alert" size={18} />
        <span>{blockingNotice}</span>
        {Boolean(actionError ?? responseError) && <button type="button" className="icon-button" aria-label="Dismiss error" onClick={() => {
          if (actionError) setActionError(null);
          else if (selectedId) setResponseError(selectedId);
        }}>
          <Icon name="close" size={16} />
        </button>}
      </div>}
      {defaultsError && <div className="workspace-notice" role="alert">
        <Icon name="alert" size={18} />
        <span>{defaultsError}</span>
        <button type="button" className="text-button" onClick={() => {
          if (newChatDefaults) saveNewChatDefaults(newChatDefaults);
          else setDefaultsRetry(value => value + 1);
        }}>Retry</button>
      </div>}

      {approval && <section className="approval-request" aria-label="Codex approval request" key={approval.id}>
        <h2><output>{approvalTitle[approval.kind]}</output></h2>
        {approvalGeneration !== live && <p>
          {approvalChat ? <ChatTitle chat={approvalChat} /> : "Another chat"} is waiting for approval.
        </p>}
        {approval.delegated === true && <p>Requested by a delegated agent.</p>}
        {approval.reason && <Markdown text={approval.reason} openLink={openChatLink} />}
        <pre>{approval.detail}</pre>
        {approval.cwd && <p>Working directory <code>{approval.cwd}</code></p>}
        <div className="approval-actions">
          <button type="button" className="secondary-button" disabled={approvalBusy}
            onClick={() => { void respondToApproval(approval.id, "decline"); }}>Decline</button>
          <button type="button" className="primary-button" disabled={approvalBusy}
            onClick={() => { void respondToApproval(approval.id, "accept"); }}>Approve once</button>
        </div>
      </section>}

      <div className={`chat-stage${ashtrayDraft ? " ashtray-stage" : isNewChat || isArchiveLanding ? " start-stage" : ""}`}>
        {ashtrayDraft && <AshtrayDraftView key={ashtrayDraft.name} draft={ashtrayDraft}
          openLink={openChatLink} review={review.editor}>
          <ManagedCiView runs={ci.runs} approved={Boolean(implementationId)} act={ci.act} error={ci.readError} />
        </AshtrayDraftView>}
        {isNewChat && <section className="welcome" aria-labelledby="welcome-title">
          <span className="welcome-mark"><Icon name={isAshtray ? "matrix" : "brand"} size={32} /></span>
          <h1 id="welcome-title">{isAshtray ? "Draft system changes" : "Start a conversation"}</h1>
        </section>}
        {isArchiveLanding && <section className="welcome" aria-labelledby="archive-title">
          <span className="welcome-mark"><Icon name="archive" size={30} /></span>
          <h1 id="archive-title">Archived chats</h1>
          <p>{chats.length > 0 ? "Select a chat from history." : "Archived chats appear here."}</p>
        </section>}

        {(isTranscript || ashtrayDraft) && <div className={ashtrayDraft ? "ashtray-chat-sidebar" : "chat-log"}>
          {ashtrayDraft && <div className="ashtray-log-heading">
            <h2 id="ashtray-log-title">Chat log</h2>
            {!following && <button className="text-button" type="button" onClick={jumpToLatest}>Jump to latest</button>}
          </div>}
          <div className="transcript" ref={transcript}
            role={ashtrayDraft ? "region" : undefined} aria-labelledby={ashtrayDraft ? "ashtray-log-title" : undefined}
            aria-label={ashtrayDraft ? undefined : "Chat messages"} tabIndex={ashtrayDraft ? 0 : undefined} onScroll={() => {
              const el = transcript.current;
              if (!el) return;
              scrollToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
              setFollowing(scrollToBottom.current);
            }}>
            <div className="transcript-content">
              {chatCursor && <button className="earlier-button text-button" type="button" onClick={loadOlder} disabled={chat.busy || !ready}>
                {chat.busy ? "Loading earlier messages…" : "Load earlier messages"}
              </button>}
              {chat.busy && turns.length === 0 && <output className="transcript-state">Loading conversation…</output>}
              {chat.error && !live && <div className="transcript-state" role="alert">
                <p>{chat.error}</p>
                <button className="text-button" type="button" onClick={() => { void chat.load(); }}>Retry</button>
              </div>}
              {!chat.busy && !chat.error && selected && turns.length === 0 && <p className="transcript-state">
                {selected.archived || ashtrayDraft ? "There are no messages in this chat." : "Send a message to continue this chat."}
              </p>}
              {renderTranscriptTurns()}
              {live?.phase === "unknown" && <div className="generation-error" role="alert">
                <p>{ashtrayDraft ? "Implementation status is uncertain. Check the chat log after reconnecting." :
                  "Delivery is uncertain. Check saved history before you send this message again."}</p>
                {!ashtrayDraft && chat.error && selectedId && ready && <button type="button" className="text-button"
                  onClick={() => {
                    const key = newDraftKey(projectId);
                    setDraft(key, drafts[selectedId] ?? live.messages.find(item => item.kind === "user")?.text ?? "");
                    setDraft(selectedId, "");
                    setOptions(selectedId);
                    newChat(projectId ?? undefined, {
                      type: isAshtray ? "ashtray" : "chat",
                      model: modelValue === "" ? undefined : modelValue,
                      effort: effortValue === "" ? undefined : effortValue,
                      permissions: permissionValue,
                    });
                  }}>Move draft to a new chat</button>}
              </div>}
              {live?.error && live.phase !== "unknown" && <p className="generation-error" role="alert">{live.error}</p>}
              {ashtray?.error && <div className="generation-error" role="alert">
                <p>{ashtray.error}</p>
                {ashtray.canRetrySave === true && selectedId && !selected.archived && ready && <button type="button"
                  className="text-button" disabled={generating || busy} onClick={() => {
                    void run(async () => {
                      await bridge.retryAshtraySave({ threadId: selectedId });
                      refresh(selectedId);
                    });
                  }}>{busy ? "Saving draft…" : "Retry saving draft"}</button>}
              </div>}
              <ActivityStatus label={activityLabel} />
            </div>
          </div>
          {ashtrayDraft && selectedId && !selected.archived && !implementationComplete &&
            (!review.revising || review.controls.canStop) && <div className="ashtray-chat-footer">
            <AshtrayDraftActions key={selectedId} threadId={selectedId} review={review.controls} stopThreadId={stopThreadId}
              stopping={live?.phase === "stopping" || stopping} comments={approvalComments.get(selectedId) ?? ""}
              canChooseAccess={canChooseAshtrayAccess} permissions={permissionValue} permissionLabels={permissionLabels}
              canApprove={canApproveAshtray} approveAgain={implementationTurn?.status === "completed"}
              onStop={stopResponse} onApprove={approveAshtrayDraft} onChangeComments={setApprovalComment}
              onChangePermissions={choosePermissions}
              ciOptions={ci.options} ciError={ci.error} ciLoading={ci.loading} />
          </div>}
        </div>}

        {showComposer && <div className="composer-area">
          {!following && isTranscript && <button className="jump-button text-button" type="button"
            onClick={jumpToLatest}>Jump to latest</button>}

          {shouldSignIn
            ? <div className="composer-signin">
              <div><Icon name="account" /><output>
                {signingIn ? "Continue in your browser." : "Sign in to send messages."}
              </output></div>
              <button className={signingIn ? "secondary-button" : "primary-button"} type="button"
                onClick={accountAction} disabled={busy || generating}>{statusText}</button>
            </div>
            : <form className="composer" onSubmit={submitMessage}>
              <label className="visually-hidden" htmlFor="compose-message">Message Codex</label>
              <textarea id="compose-message" ref={composer} rows={1} value={draft} onKeyDown={composerKey}
                onChange={event => setDraft(draftKey, event.target.value)}
                placeholder={online ? (isAshtray ? "Describe the changes you want to draft" : "Message Codex") : "Codex is offline"}
                disabled={!canCompose || (isAshtray && generating)} maxLength={65_536} />
              {stopThreadId
                ? <button type="button" className="send-button" aria-label="Stop response" title="Stop response"
                  disabled={live?.phase === "stopping" || stopping} onClick={() => { void stopResponse(stopThreadId); }}>
                  <Icon name="stop" size={22} />
                </button>
                : <button type="submit" className="send-button" aria-label="Send message" title="Send message"
                  disabled={!canCompose || busy || generating || !draft.trim() || unreachableChat}>
                  <Icon name="arrow-up" size={22} />
                </button>}
            </form>}
        </div>}
      </div>
    </main>

    <TeleteEditors folders={folders} bridge={bridge} state={telete} refreshPreview={ci.refreshPreview} />

    {editingGuidelines && <AppDialog title="Ashtray guidelines" onCancel={closeGuidelines} busy={savingGuidelines}>
      <AshtrayGuidelinesForm bridge={bridge} busy={savingGuidelines} onBusyChange={setSavingGuidelines}
        onClose={closeGuidelines} />
    </AppDialog>}

    {confirmation && <AppDialog title={dialogTitle} onCancel={closeConfirmation} busy={busy}>
      <form onSubmit={submitConfirmation}>
        <div className="dialog-body">
          {confirmation.type === "logout" && <p>You can still read saved chats. Sign in again to send messages.</p>}
          {confirmation.type === "rename" && <>
            <label htmlFor="dialog-value">Chat name</label>
            <input id="dialog-value" type="text" value={dialogValue} maxLength={256}
              onFocus={event => event.target.select()} onChange={event => setDialogValue(event.target.value)} disabled={busy} required />
          </>}
          {confirmation.type === "delete" && <p>This deletes the chat, its messages, and any subagent chats from local history.</p>}
          {confirmation.type === "delete" && ashtrayDraft && <p>The saved draft stays in Ashtray.</p>}
          {confirmation.type === "revert" && <p>This removes the selected turn and all later turns.</p>}
          {confirmation.type === "branch" && <>
            <p>The new chat starts with the messages before this turn. The original chat is kept.</p>
            {confirmation.regenerate !== true && <>
              <label htmlFor="dialog-value">Message</label>
              <textarea id="dialog-value" value={dialogValue} rows={5} maxLength={65_536}
                onChange={event => setDialogValue(event.target.value)} disabled={busy} required />
            </>}
          </>}
          {dialogError && <p className="dialog-error" role="alert">{dialogError}</p>}
        </div>
        <div className="dialog-footer">
          <button type="button" className="secondary-button" disabled={busy} onClick={closeConfirmation}>Cancel</button>
          <button type="submit" className={destructive ? "danger-button" : "primary-button"}
            disabled={busy || (textRequired && !dialogValue.trim())}>{busy ? "Please wait…" : actionLabel}</button>
        </div>
      </form>
    </AppDialog>}
  </div>;
}
