import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSummary, NewChatDefaults } from "../shared/rpc";
import type { useWorkspaceConnection } from "./use-workspace-connection";

export type SelectedChat = { id: string; archived: boolean; summary?: ChatSummary; projectId?: string | null };

type DraftSubmission = { clientId: string; projectId?: string; pending: boolean };

export function newDraftKey(projectId?: string | null) {
  return projectId ? `project:${projectId}` : "";
}

export function useWorkspaceViewport() {
  const [following, setFollowing] = useState(true);
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollToBottom = useRef(true);
  const earlierPosition = useRef<{ top: number; height: number } | null>(null);

  const follow = useCallback(() => {
    scrollToBottom.current = true;
    setFollowing(true);
  }, []);

  const resetViewport = useCallback(() => {
    earlierPosition.current = null;
    follow();
  }, [follow]);

  function updateFollowing() {
    const el = transcript.current;
    if (!el) return;
    scrollToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
    setFollowing(scrollToBottom.current);
  }

  function jumpToLatest() {
    scrollToBottom.current = true;
    setFollowing(true);
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }

  function rememberPosition() {
    const el = transcript.current;
    if (!el) return false;
    earlierPosition.current = { height: el.scrollHeight, top: el.scrollTop };
    return true;
  }

  const sizeComposer = useCallback(() => {
    const el = composer.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, []);

  const restorePosition = useCallback((busy: boolean) => {
    const el = transcript.current;
    if (!el) return;
    const earlier = earlierPosition.current;
    if (earlier && !busy) {
      el.scrollTop = earlier.top + el.scrollHeight - earlier.height;
      earlierPosition.current = null;
    } else if (!earlier && scrollToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  return { composer, transcript, following, follow, resetViewport,
    updateFollowing, jumpToLatest, rememberPosition, sizeComposer, restorePosition };
}

function useChatMenu() {
  const [showMenu, setShowMenu] = useState(false);
  const actions = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const { target } = event;
      if (!(target instanceof globalThis.Node && actions.current?.contains(target) === true)) setShowMenu(false);
    }
    function onEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setShowMenu(false);
    }
    if (showMenu) {
      globalThis.document.addEventListener("pointerdown", onPointerDown);
      globalThis.document.addEventListener("keydown", onEscape);
    }
    return () => {
      if (!showMenu) return;
      globalThis.document.removeEventListener("pointerdown", onPointerDown);
      globalThis.document.removeEventListener("keydown", onEscape);
    };
  }, [showMenu]);

  const hideMenu = useCallback(() => setShowMenu(false), []);
  return { actions, showMenu, setShowMenu, hideMenu };
}

export function useWorkspaceNavigation(
  connection: ReturnType<typeof useWorkspaceConnection>,
  viewport: ReturnType<typeof useWorkspaceViewport>,
  setActionError: (error: string | null) => void,
) {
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

  function newChat(folderId?: string, recovery?: NewChatDefaults) {
    setArchived(false);
    selectChat(null, folderId, recovery);
    globalThis.requestAnimationFrame(() => composer.current?.focus());
  }

  function changeHistory(value: boolean) {
    if (archived === value) return;
    setArchived(value);
    selectChat(null);
  }

  return {
    archived, setArchived, selected, selectedId: selected?.id, selectChat, newProjectId, newChat, changeHistory,
    recoveredOptions, setRecoveredOptions, draftSubmission, recordDraftSubmission, isCurrentSubmission,
    sidebarOpen, setSidebarOpen, menu, draftKey: selected?.id ?? newDraftKey(newProjectId),
  };
}
