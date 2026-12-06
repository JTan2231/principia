import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityMessage, NewChatDefaults } from "../shared/rpc";
import { upsertLateActivity } from "./conversation";
import type { LateActivity } from "./conversation";
import { useNavigation } from "./use-navigation";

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
  viewport: ReturnType<typeof useWorkspaceViewport>,
  setActionError: (error: string | null) => void,
) {
  const { composer, resetViewport } = viewport;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [lateActivity, setLateActivity] = useState<LateActivity>(() => new Map());
  const menu = useChatMenu();
  const { hideMenu } = menu;
  const resetView = useCallback(() => {
    resetViewport();
    setLateActivity(new Map());
    hideMenu();
    setSidebarOpen(false);
    setActionError(null);
  }, [hideMenu, resetViewport, setActionError]);
  const navigation = useNavigation(resetView);
  const { openComposer } = navigation;

  const recordLateActivity = useCallback((turnId: string, message: ActivityMessage) => {
    setLateActivity(previous => upsertLateActivity(previous, turnId, message));
  }, []);

  function newChat(folderId?: string, recovery?: NewChatDefaults) {
    openComposer(folderId, recovery);
    globalThis.requestAnimationFrame(() => composer.current?.focus());
  }

  return {
    ...navigation, selectedId: navigation.selected?.id, newChat, sidebarOpen, setSidebarOpen, menu,
    lateActivity, recordLateActivity,
  };
}
