import { useCallback, useEffect, useRef, useState } from "react";
import type { LateActivity } from "./conversation";
import type { NewChatDefaults } from "./snapshots";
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

type WorkspaceSurface = "chat" | "chooser" | "framebook" | "telete";

type WorkspaceNavigationResult = ReturnType<typeof useNavigation> & {
  readonly openSourceChat: (threadId: string) => void;
  readonly surface: WorkspaceSurface;
  readonly lateActivity: LateActivity;
  readonly menu: ReturnType<typeof useChatMenu>;
  readonly newChat: (folderId?: string | null, recovery?: NewChatDefaults) => string;
  readonly selectedId: string | undefined;
  readonly setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readonly sidebarOpen: boolean;
};

const emptyActivity: LateActivity = new Map();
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

const useWorkspaceSurface = (navigation: ReturnType<typeof useNavigation>, setSidebarOpen: (open: boolean) => void): Pick<WorkspaceNavigationResult, "openSourceChat" | "openTelete" | "surface"> => {
  const { openChat, openTelete: showTelete } = navigation;
  const openSourceChat = useCallback((threadId: string) => {
    openChat({ id: threadId });
    focusWorkspace("chat");
  }, [openChat]);

  const openTelete = useCallback(() => {
    showTelete();
    setSidebarOpen(false);
    focusWorkspace("telete");
  }, [setSidebarOpen, showTelete]);
  let surface: WorkspaceSurface = "chat";
  const { kind } = navigation.view;
  if (kind === "telete" || kind === "chooser" || kind === "framebook") { surface = kind; }

  return { openSourceChat, openTelete, surface };
};

const useWorkspaceNavigation = (
  { composer, resetViewport }: ReturnType<typeof useWorkspaceViewport>,
  setActionError: (error: string) => void,
  discussion = false,
): WorkspaceNavigationResult => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menu = useChatMenu();
  const { hideMenu } = menu;
  const resetView = useCallback(() => {
    resetViewport();
    hideMenu();
    setSidebarOpen(false);
    setActionError("");
  }, [hideMenu, resetViewport, setActionError]);
  const navigation = useNavigation(resetView, discussion);
  const { openComposer } = navigation;
  const newChat = useCallback((folderId?: string | null, recovery?: NewChatDefaults) => {
    const key = openComposer(folderId, recovery);
    globalThis.requestAnimationFrame(() => composer.current?.focus());
    return key;
  }, [composer, openComposer]);

  return {
    ...navigation, ...useWorkspaceSurface(navigation, setSidebarOpen),
    lateActivity: navigation.selected?.lateActivity ?? emptyActivity, menu, newChat, selectedId: navigation.selected?.id, setSidebarOpen, sidebarOpen,
  };
};

export { useWorkspaceNavigation, useWorkspaceViewport };
