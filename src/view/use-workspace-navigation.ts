import type { ChatSummary, NewChatDefaults } from "./snapshots";
import { hasText } from "#src/shared/text";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useWorkspaceConnection } from "./use-workspace-connection";

const followThresholdPixels = 72;
const maximumComposerHeight = 176;

interface WorkspaceViewportResult {
  readonly composer: React.RefObject<HTMLTextAreaElement | null>;
  readonly follow: () => void;
  readonly following: boolean;
  readonly jumpToLatest: () => void;
  readonly rememberPosition: () => boolean;
  readonly resetViewport: () => void;
  readonly restorePosition: (busy: boolean) => void;
  readonly sizeComposer: () => void;
  readonly transcript: React.RefObject<HTMLDivElement | null>;
  readonly updateFollowing: () => void;
}

interface ChatMenuResult {
  readonly actions: React.RefObject<HTMLDivElement | null>;
  readonly hideMenu: () => void;
  readonly setShowMenu: React.Dispatch<React.SetStateAction<boolean>>;
  readonly showMenu: boolean;
}

interface WorkspaceNavigationResult {
  readonly archived: boolean;
  readonly changeHistory: (value: boolean) => void;
  readonly draftKey: string;
  readonly draftSubmission: DraftSubmission | null;
  readonly isCurrentSubmission: (clientId: string) => boolean;
  readonly menu: ReturnType<typeof useChatMenu>;
  readonly newChat: (folderId?: string, recovery?: NewChatDefaults) => void;
  readonly newProjectId: string | undefined;
  readonly recordDraftSubmission: (submission: DraftSubmission | null) => void;
  readonly recoveredOptions: NewChatDefaults | undefined;
  readonly selectChat: (next: SelectedChat | null, nextProjectId?: string, recovery?: NewChatDefaults) => void;
  readonly selected: SelectedChat | null;
  readonly selectedId: string | undefined;
  readonly setArchived: React.Dispatch<React.SetStateAction<boolean>>;
  readonly setRecoveredOptions: React.Dispatch<React.SetStateAction<NewChatDefaults | undefined>>;
  readonly setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly sidebarOpen: boolean;
}

interface SelectedChat { readonly id: string; readonly archived: boolean; readonly summary?: ChatSummary; readonly projectId?: string | null }

interface DraftSubmission { readonly clientId: string; readonly projectId?: string; readonly pending: boolean }

const newDraftKey = (projectId?: string | null) : string => {
  if (hasText(projectId)) { return `project:${projectId}`; }
return "";
};

const useWorkspaceViewport = ()  : WorkspaceViewportResult => {
  const [following, setFollowing] = useState(true);
const composer = useRef<HTMLTextAreaElement>(null);
const transcript = useRef<HTMLDivElement>(null);
const scrollToBottom = useRef(true);
const earlierPosition = useRef<{ readonly top: number; readonly height: number } | undefined>(undefined);
const follow = useCallback(() => {
    scrollToBottom.current = true;
    setFollowing(true);
  }, []);
const resetViewport = useCallback(() => {
    earlierPosition.current = undefined;
    follow();
  }, [follow]);

  const updateFollowing = () : void => {
    const el = transcript.current;
    if (!el) {return;}
    scrollToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < followThresholdPixels;
    setFollowing(scrollToBottom.current);
  };

  const jumpToLatest = () : void => {
    scrollToBottom.current = true;
    setFollowing(true);
    if (transcript.current) {transcript.current.scrollTop = transcript.current.scrollHeight;}
  };

  const rememberPosition = () : boolean => {
    const el = transcript.current;
    if (!el) {return false;}
    earlierPosition.current = { height: el.scrollHeight, top: el.scrollTop };
    return true;
  };

  const sizeComposer = useCallback(() => {
    const el = composer.current;
    if (!el) {return;}
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maximumComposerHeight)}px`;
  }, []);
const restorePosition = useCallback((busy: boolean) => {
    const el = transcript.current;
    if (!el) {return;}
    const earlier = earlierPosition.current;
    if (earlier && !busy) {
      el.scrollTop = earlier.top + el.scrollHeight - earlier.height;
      earlierPosition.current = undefined;
    } else if (!earlier && scrollToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  return { composer, follow, following, jumpToLatest, rememberPosition, resetViewport, restorePosition, sizeComposer, transcript, updateFollowing };
};

const useChatMenu = ()  : ChatMenuResult => {
  const [showMenu, setShowMenu] = useState(false);
const actions = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) : void => {
      const { target } = event;
      if (!(target instanceof globalThis.Node && actions.current?.contains(target) === true)) {setShowMenu(false);}
    };
    const onEscape = (event: globalThis.KeyboardEvent) : void => {
      if (event.key === "Escape") {setShowMenu(false);}
    };
    if (showMenu) {
      globalThis.document.addEventListener("pointerdown", onPointerDown);
      globalThis.document.addEventListener("keydown", onEscape);
    }
    return (): void => {
      if (!showMenu) {return;}
      globalThis.document.removeEventListener("pointerdown", onPointerDown);
      globalThis.document.removeEventListener("keydown", onEscape);
    };
  }, [showMenu]);

  const hideMenu = useCallback(() =>{  setShowMenu(false); }, []);
  return { actions, hideMenu, setShowMenu, showMenu };
};

const useWorkspaceNavigation = (
  connection: ReturnType<typeof useWorkspaceConnection>,
  viewport: ReturnType<typeof useWorkspaceViewport>,
  setActionError: (error: string | null) => void,
)  : WorkspaceNavigationResult => {
  const { setCurrentSelection, clearLateActivity } = connection;
const { composer, resetViewport } = viewport;
const [archived, setArchived] = useState(false);
const [selected, setSelected] = useState<SelectedChat | null>(null);
const [recoveredOptions, setRecoveredOptions] = useState<NewChatDefaults>();
const [newProjectId, setNewProjectId] = useState<string>();
const [draftSubmission, setDraftSubmission] = useState<DraftSubmission | null>(null);
const [sidebarOpen, setSidebarOpen] = useState(false);
const currentDraftSubmission = useRef<string | null>(null);
const recordDraftSubmission = useCallback((submission: DraftSubmission | null) => {
    currentDraftSubmission.current = submission?.clientId ?? null;
    setDraftSubmission(submission);
  }, []);
const isCurrentSubmission = useCallback((clientId: string) => currentDraftSubmission.current === clientId, []);
const menu = useChatMenu();
const { hideMenu } = menu;
const selectChat = useCallback((next: SelectedChat | null, nextProjectId?: string, recovery?: NewChatDefaults) => {
    setCurrentSelection(next?.id ?? newDraftKey(nextProjectId));
    resetViewport();
    clearLateActivity();
    setSelected(next);
    setNewProjectId(nextProjectId);
    setRecoveredOptions(recovery);
    recordDraftSubmission(null);
    hideMenu();
    setSidebarOpen(false);
    setActionError(null);
  }, [clearLateActivity, hideMenu, recordDraftSubmission, resetViewport, setActionError, setCurrentSelection]);

  const newChat = (folderId?: string, recovery?: NewChatDefaults) : void => {
    setArchived(false);
    selectChat(null, folderId, recovery);
    globalThis.requestAnimationFrame(() => composer.current?.focus());
  };

  const changeHistory = (value: boolean) : void => {
    if (archived === value) {return;}
    setArchived(value);
    selectChat(null);
  };

  return {
    archived, changeHistory, draftKey: selected?.id ?? newDraftKey(newProjectId), draftSubmission, isCurrentSubmission, menu, newChat, newProjectId, recordDraftSubmission, recoveredOptions, selectChat, selected, selectedId: selected?.id, setArchived, setRecoveredOptions, setSidebarOpen, sidebarOpen,
  };
};

export { newDraftKey, useWorkspaceNavigation, useWorkspaceViewport, type SelectedChat };
