import { useCallback, useRef, useState } from "react";
import type { AppState, ChatSummary, NewChatDefaults } from "../shared/rpc";
import { generationFor } from "./conversation";

export type SelectedChat = { id: string; archived: boolean; summary?: ChatSummary; projectId?: string | null };

type ComposerView = { kind: "composer"; projectId?: string; recoveredOptions?: NewChatDefaults };
type NavigationView =
  | ComposerView
  | { kind: "first-send"; composer: ComposerView; clientId: string; pending: boolean }
  | { kind: "chat"; chat: SelectedChat }
  | { kind: "archive" };

const recent: ComposerView = { kind: "composer" };
const archive: NavigationView = { kind: "archive" };

function isArchived(view: NavigationView) {
  return view.kind === "archive" || (view.kind === "chat" && view.chat.archived);
}

export function newDraftKey(projectId?: string | null) {
  return projectId ? `project:${projectId}` : "";
}

export function useNavigation(resetView: () => void) {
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

  const openComposer = useCallback((projectId?: string, recoveredOptions?: NewChatDefaults) => {
    navigate({ kind: "composer", projectId, recoveredOptions });
  }, [navigate]);

  const changeHistory = useCallback((archived: boolean) => {
    if (archived === isArchived(current.current)) return;
    navigate(archived ? archive : recent);
  }, [navigate]);

  const isCurrentChat = useCallback((threadId: string) => {
    const active = current.current;
    return active.kind === "chat" && active.chat.id === threadId;
  }, []);

  const openChat = useCallback((chat: SelectedChat, ifCurrentThreadId?: string) => {
    if (ifCurrentThreadId !== undefined && !isCurrentChat(ifCurrentThreadId)) return;
    navigate({ kind: "chat", chat });
  }, [isCurrentChat, navigate]);

  const closeChat = useCallback((threadId: string) => {
    if (isCurrentChat(threadId)) navigate(isArchived(current.current) ? archive : recent);
  }, [isCurrentChat, navigate]);

  const updateRecoveredOptions = useCallback((changes: NewChatDefaults) => {
    const active = current.current;
    const composer = active.kind === "first-send" ? active.composer : active;
    if (composer.kind !== "composer" || !composer.recoveredOptions) return;
    const updated = { ...composer, recoveredOptions: { ...composer.recoveredOptions, ...changes } };
    setNavigation(active.kind === "first-send" ? { ...active, composer: updated } : updated);
  }, [setNavigation]);

  const startFirstSend = useCallback((clientId: string, draftKey: string) => {
    const active = current.current;
    if (active.kind === "first-send" && active.pending) return false;
    const composer = active.kind === "first-send" ? active.composer : active;
    if (composer.kind !== "composer" || newDraftKey(composer.projectId) !== draftKey) return false;
    setNavigation({ kind: "first-send", composer, clientId, pending: true });
    return true;
  }, [setNavigation]);

  const resolveFirstSend = useCallback((clientId: string, threadId: string, summary?: ChatSummary) => {
    const active = current.current;
    if (active.kind !== "first-send" || active.clientId !== clientId) return;
    openChat({ id: threadId, archived: false, summary, projectId: active.composer.projectId });
  }, [openChat]);

  const observeAppState = useCallback((state: AppState) => {
    const active = current.current;
    if (active.kind !== "first-send") return;
    const generation = generationFor(state, active.clientId);
    if (generation?.threadId) resolveFirstSend(active.clientId, generation.threadId, generation.chat);
  }, [resolveFirstSend]);

  const failFirstSend = useCallback((clientId: string, hasGeneration: boolean) => {
    const active = current.current;
    if (active.kind !== "first-send" || active.clientId !== clientId) return false;
    setNavigation(hasGeneration ? { ...active, pending: false } : active.composer);
    return true;
  }, [setNavigation]);

  const selected = view.kind === "chat" ? view.chat : null;
  const submission = view.kind === "first-send" ? view : null;
  const composer = view.kind === "composer" ? view : submission?.composer;
  const composerProjectId = composer?.projectId;
  return {
    view, selected, submission, composerProjectId, recoveredOptions: composer?.recoveredOptions, archived: isArchived(view),
    draftKey: selected?.id ?? newDraftKey(composerProjectId),
    openComposer, changeHistory, openChat, closeChat, isCurrentChat, updateRecoveredOptions,
    startFirstSend, resolveFirstSend, observeAppState, failFirstSend,
  };
}
