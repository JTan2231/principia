import type { ActivityMessage, NewChatDefaults } from "./snapshots";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LateActivity } from "./conversation";
import { upsertLateActivity } from "./conversation";
import { useNavigation } from "./use-navigation";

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

type WorkspaceSurface = "chat" | "telete";

type WorkspaceNavigationResult = ReturnType<typeof useNavigation> & ReturnType<typeof useWorkspaceSurface> & {
  readonly lateActivity: LateActivity;
  readonly menu: ReturnType<typeof useChatMenu>;
  readonly newChat: (folderId?: string | null, recovery?: NewChatDefaults) => void;
  readonly recordLateActivity: (turnId: string, message: ActivityMessage) => void;
  readonly selectedId: string | undefined;
  readonly setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly sidebarOpen: boolean;
};

const followThresholdPixels = 72;
const maximumComposerHeight = 176;

const useComposerSize = (): Pick<WorkspaceViewportResult, "composer" | "sizeComposer"> => {
  const composer = useRef<HTMLTextAreaElement>(null);
  const sizeComposer = useCallback(() => {
    const el = composer.current;
    if (!el) { return; }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maximumComposerHeight)}px`;
  }, []);

  return { composer, sizeComposer };
};

const useFollowScroll = (): Pick<WorkspaceViewportResult, "follow" | "following" | "transcript" | "jumpToLatest" | "updateFollowing"> & { readonly scrollToBottom: React.RefObject<boolean>; } => {
  const [following, setFollowing] = useState(true);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollToBottom = useRef(true);

  const follow = useCallback(() => {
    scrollToBottom.current = true;
    setFollowing(true);
  }, []);

  const updateFollowing = (): void => {
    const el = transcript.current;
    if (!el || el.clientHeight === 0) { return; }
    scrollToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < followThresholdPixels;
    setFollowing(scrollToBottom.current);
  };

  const jumpToLatest = (): void => {
    scrollToBottom.current = true;
    setFollowing(true);
    if (transcript.current) { transcript.current.scrollTop = transcript.current.scrollHeight; }
  };

  return { follow, following, jumpToLatest, scrollToBottom, transcript, updateFollowing };
};
const useWorkspaceViewport = (): WorkspaceViewportResult => {
  const { transcript, scrollToBottom, follow, following, jumpToLatest, updateFollowing } = useFollowScroll();
  const earlierPosition = useRef<{ readonly top: number; readonly height: number; } | false>(false);
  const resetViewport = useCallback(() => {
    earlierPosition.current = false;
    follow();
  }, [follow]);

  const rememberPosition = (): boolean => {
    const el = transcript.current;
    if (!el) { return false; }
    earlierPosition.current = { height: el.scrollHeight, top: el.scrollTop };
    return true;
  };

  const restorePosition = useCallback((busy: boolean) => {
    const el = transcript.current;
    if (!el || el.clientHeight === 0) { return; }
    const earlier = earlierPosition.current;
    if (earlier !== false && !busy) {
      el.scrollTo({ top: earlier.top + el.scrollHeight - earlier.height });
      earlierPosition.current = false;
    } else if (earlier === false && scrollToBottom.current) {
      el.scrollTo({ top: el.scrollHeight });
    }
  }, [scrollToBottom, transcript]);

  return { ...useComposerSize(), follow, following, jumpToLatest, rememberPosition, resetViewport, restorePosition, transcript, updateFollowing };
};

const useChatMenu = (): ChatMenuResult => {
  const [showMenu, setShowMenu] = useState(false);
  const actions = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: { readonly target: unknown; }): void => {
      const { target } = event;
      if (!(target instanceof globalThis.Node && actions.current?.contains(target) === true)) { setShowMenu(false); }
    };
    const onEscape = (event: Readonly<Pick<globalThis.KeyboardEvent, "key">>): void => {
      if (event.key === "Escape") { setShowMenu(false); }
    };
    if (showMenu) {
      globalThis.document.addEventListener("pointerdown", onPointerDown);
      globalThis.document.addEventListener("keydown", onEscape);
    }
    return (): void => {
      if (!showMenu) { return; }
      globalThis.document.removeEventListener("pointerdown", onPointerDown);
      globalThis.document.removeEventListener("keydown", onEscape);
    };
  }, [showMenu]);

  const hideMenu = useCallback(() => { setShowMenu(false); }, []);
  return { actions, hideMenu, setShowMenu, showMenu };
};

const focusWorkspace = (surface: WorkspaceSurface): void => {
  globalThis.requestAnimationFrame(() => globalThis.document.querySelector<HTMLElement>(`#${surface}-workspace`)?.focus());
};

const useWorkspaceSurface = (
  openChat: ReturnType<typeof useNavigation>["openChat"],
  setSidebarOpen: (open: boolean) => void,
): {
  readonly openSourceChat: (threadId: string) => void;
  readonly showSurface: (surface: WorkspaceSurface) => void;
  readonly surface: WorkspaceSurface;
} => {
  const [surface, setSurface] = useState<WorkspaceSurface>("chat");
  const showSurface = useCallback((next: WorkspaceSurface) => {
    setSurface(next);
    setSidebarOpen(false);
    focusWorkspace(next);
  }, [setSidebarOpen]);
  const openSourceChat = useCallback((threadId: string) => {
    openChat({ id: threadId });
    setSurface("chat");
    focusWorkspace("chat");
  }, [openChat]);
  return { openSourceChat, showSurface, surface };
};

const useWorkspaceNavigation = (
  { composer, resetViewport }: ReturnType<typeof useWorkspaceViewport>,
  setActionError: (error: string) => void,
): WorkspaceNavigationResult => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [lateActivity, setLateActivity] = useState<LateActivity>(() => new Map());
  const menu = useChatMenu();
  const { hideMenu } = menu;
  const resetView = useCallback(() => {
    resetViewport();
    setLateActivity(new Map());
    hideMenu();
    setSidebarOpen(false);
    setActionError("");
  }, [hideMenu, resetViewport, setActionError]);
  const navigation = useNavigation(resetView);

  const recordLateActivity = useCallback((turnId: string, message: ActivityMessage) => {
    setLateActivity(previous => upsertLateActivity(previous, turnId, message));
  }, []);

  const newChat = (folderId?: string | null, recovery?: NewChatDefaults): void => {
    navigation.openComposer(folderId, recovery);
    globalThis.requestAnimationFrame(() => composer.current?.focus());
  };

  return {
    ...navigation, ...useWorkspaceSurface(navigation.openChat, setSidebarOpen),
    lateActivity, menu, newChat, recordLateActivity, selectedId: navigation.selected?.id, setSidebarOpen, sidebarOpen,
  };
};

export { useWorkspaceNavigation, useWorkspaceViewport };
