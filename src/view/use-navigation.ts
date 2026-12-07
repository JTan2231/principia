import type { AppState, ChatSummary, NewChatDefaults } from "./snapshots";
import { useCallback, useRef, useState } from "react";
import { generationFor } from "./conversation";
import { hasText } from "#src/shared/text";

interface NavigationResult {
  readonly closeChat: (threadId: string) => void;
  readonly composerProjectId?: string;
  readonly draftKey: string;
  readonly failFirstSend: (clientId: string, hasGeneration: boolean) => boolean;
  readonly isCurrentChat: (threadId: string) => boolean;
  readonly observeAppState: (state: AppState) => void;
  readonly openChat: (chat: SelectedChat) => void;
  readonly openComposer: (projectId?: string | null, recoveredOptions?: NewChatDefaults) => void;
  readonly recoveredOptions?: NewChatDefaults;
  readonly resolveFirstSend: (clientId: string, threadId: string, summary?: ChatSummary) => void;
  readonly selected?: SelectedChat;
  readonly startFirstSend: (clientId: string, draftKey: string) => boolean;
  readonly submission?: { readonly kind: "first-send"; readonly composer: ComposerView; readonly clientId: string; readonly pending: boolean; };
  readonly updateRecoveredOptions: (changes: NewChatDefaults) => void;
  readonly view: NavigationView;
}

interface SelectedChat { readonly id: string; readonly summary?: ChatSummary; readonly projectId?: string | null; }

interface ComposerView { readonly kind: "composer"; readonly projectId?: string; readonly recoveredOptions?: NewChatDefaults; }
type NavigationView =
  | ComposerView
  | { readonly kind: "first-send"; readonly composer: ComposerView; readonly clientId: string; readonly pending: boolean; }
  | { readonly kind: "chat"; readonly chat: SelectedChat; };

const recent: ComposerView = { kind: "composer" };

const newDraftKey = (projectId?: string | null): string => {
  if (hasText(projectId)) { return `project:${projectId}`; }
  return "";
};

const submittedComposer = (active: NavigationView): Exclude<NavigationView, { readonly kind: "first-send"; }> => {
  if (active.kind === "first-send") { return active.composer; }
  return active;
};

const useViewNavigation = (resetView: () => void): Pick<NavigationResult, "view" | "isCurrentChat" | "openComposer" | "closeChat" | "openChat"> & { readonly current: React.RefObject<NavigationView>; readonly setNavigation: (view: NavigationView) => void; } => {
  const [view, setView] = useState<NavigationView>(recent);
  // Bridge events and RPC replies can arrive before React renders the new view.
  const current = useRef<NavigationView>(recent);

  const setNavigation = useCallback((next: NavigationView) => {
    current.current = next;
    setView(next);
  }, []);

  const navigate = useCallback((next: NavigationView) => {
    setNavigation(next);
    resetView();
  }, [resetView, setNavigation]);

  const openComposer = useCallback((projectId?: string | null, recoveredOptions?: NewChatDefaults) => {
    const next: ComposerView = { kind: "composer", recoveredOptions };
    if (hasText(projectId)) { navigate({ ...next, projectId }); return; }
    navigate(next);
  }, [navigate]);

  const isCurrentChat = useCallback((threadId: string) => {
    const active = current.current;
    return active.kind === "chat" && active.chat.id === threadId;
  }, []);

  const openChat = useCallback((chat: SelectedChat) => {
    navigate({ chat, kind: "chat" });
  }, [navigate]);

  const closeChat = useCallback((threadId: string) => {
    if (isCurrentChat(threadId)) { navigate(recent); }
  }, [isCurrentChat, navigate]);

  return { closeChat, current, isCurrentChat, openChat, openComposer, setNavigation, view };
};

const useSubmission = ({ current, setNavigation }: Pick<ReturnType<typeof useViewNavigation>, "current" | "setNavigation" | "openChat">): Pick<NavigationResult, "updateRecoveredOptions" | "startFirstSend"> => {
  const updateRecoveredOptions = useCallback((changes: NewChatDefaults) => {
    const active = current.current;
    const composer = submittedComposer(active);
    if (composer.kind !== "composer" || !composer.recoveredOptions) { return; }
    const updated = { ...composer, recoveredOptions: { ...composer.recoveredOptions, ...changes } };
    if (active.kind === "first-send") { setNavigation({ ...active, composer: updated }); return; }
    setNavigation(updated);
  }, [current, setNavigation]);

  const startFirstSend = useCallback((clientId: string, draftKey: string) => {
    const active = current.current;
    if (active.kind === "first-send" && active.pending) { return false; }
    const composer = submittedComposer(active);
    if (composer.kind !== "composer" || newDraftKey(composer.projectId) !== draftKey) { return false; }
    setNavigation({ clientId, composer, kind: "first-send", pending: true });
    return true;
  }, [current, setNavigation]);

  return { startFirstSend, updateRecoveredOptions };
};

const useSubmissionResult = ({ openChat, current, setNavigation }: Pick<ReturnType<typeof useViewNavigation>, "current" | "setNavigation" | "openChat">): Pick<NavigationResult, "resolveFirstSend" | "observeAppState" | "failFirstSend"> => {
  const resolveFirstSend = useCallback((clientId: string, threadId: string, summary?: ChatSummary) => {
    const active = current.current;
    if (active.kind !== "first-send" || active.clientId !== clientId) { return; }
    openChat({ id: threadId, projectId: active.composer.projectId, summary });
  }, [current, openChat]);

  const observeAppState = useCallback((state: AppState) => {
    const active = current.current;
    if (active.kind !== "first-send") { return; }
    const generation = generationFor(state, active.clientId);
    // A failed discussion start can remove the provisional thread before it accepts a turn.
    if (hasText(generation?.threadId) && (!generation.chat?.draftDiscussion || hasText(generation.turnId))) {
      resolveFirstSend(active.clientId, generation.threadId, generation.chat);
    }
  }, [current, resolveFirstSend]);

  const failFirstSend = useCallback((clientId: string, hasGeneration: boolean) => {
    const active = current.current;
    if (active.kind !== "first-send" || active.clientId !== clientId) { return false; }
    if (hasGeneration) { setNavigation({ ...active, pending: false }); }
    else { setNavigation(active.composer); }
    return true;
  }, [current, setNavigation]);

  return { failFirstSend, observeAppState, resolveFirstSend };
};

const navigationSelection = (view: NavigationView): Pick<NavigationResult, "selected" | "submission" | "composerProjectId" | "recoveredOptions" | "draftKey"> => {
  if (view.kind === "chat") { return { draftKey: view.chat.id, selected: view.chat }; }
  if (view.kind === "first-send") { return { ...navigationSelection(view.composer), submission: view }; }
  return { composerProjectId: view.projectId, draftKey: newDraftKey(view.projectId), recoveredOptions: view.recoveredOptions };
};
const useNavigation = (resetView: () => void): NavigationResult => {
  const navigation = useViewNavigation(resetView);
  const submission = useSubmission(navigation);
  const result = useSubmissionResult(navigation);
  return { ...navigation, ...submission, ...result, ...navigationSelection(navigation.view) };
};

export { newDraftKey, type SelectedChat, useNavigation };
