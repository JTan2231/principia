import { useCallback, useState } from "react";
import type { AppBridge } from "../shared/rpc";
import { messageFor } from "./feed";
import type { useChatSettings } from "./use-chat-settings";
import { generationFor } from "./use-workspace-connection";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceActions } from "./use-workspace-actions";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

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

function useStopResponse(bridge: AppBridge, setResponseError: (threadId: string, error?: string) => void) {
  const [stoppingThreads, setStoppingThreads] = useState(() => new Set<string>());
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

  return { stoppingThreads, stopResponse };
}

export function useChatDelivery(
  bridge: AppBridge,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
  actions: ReturnType<typeof useWorkspaceActions>,
  setOptions: ReturnType<typeof useChatSettings>["setOptions"],
) {
  const { latestApp, refresh } = connection;
  const { isCurrentSubmission, recordDraftSubmission, selectChat } = navigation;
  const { setActionError } = actions;
  const [drafts, setDrafts] = useState<Partial<Record<string, string>>>({});
  const [approvalComments, setApprovalComments] = useState(() => new Map<string, string>());
  const [sendingThreads, setSendingThreads] = useState(() => new Set<string>());
  const [responseErrors, setResponseErrors] = useState(() => new Map<string, string>());
  const setResponseError = useCallback((threadId: string, error?: string) => {
    setResponseErrors(previous => withChatText(previous, threadId, error));
  }, []);
  const { stoppingThreads, stopResponse } = useStopResponse(bridge, setResponseError);
  const [answeringApprovals, setAnsweringApprovals] = useState(() => new Set<string>());

  function setDraft(key: string, text: string) {
    setDrafts(previous => ({ ...previous, [key]: text }));
  }

  const setApprovalComment = useCallback((threadId: string, comments?: string) => {
    setApprovalComments(previous => withChatText(previous, threadId, comments));
  }, []);

  const setSending = useCallback((id: string, pending: boolean) => {
    setSendingThreads(previous => withPending(previous, id, pending));
  }, []);

  async function sendMessage(params: Parameters<AppBridge["send"]>[0], key: string) {
    const { threadId, projectId: folderId, text, model, effort, permissions } = params;
    const clientId = globalThis.crypto.getRandomValues(new Uint32Array(4)).join("-");
    const submission = { clientId, projectId: folderId, pending: true };
    setActionError(null);
    if (threadId) {
      setResponseError(threadId);
      setSending(threadId, true);
    } else {
      recordDraftSubmission(submission);
    }
    setDrafts(previous => previous[key] === text ? { ...previous, [key]: "" } : previous);
    try {
      const result = await bridge.send({ ...params, clientId });
      if (!threadId && isCurrentSubmission(clientId)) {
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
          if (isCurrentSubmission(clientId)) {
            selectChat({ id: targetId, archived: false, summary: generation?.chat, projectId: folderId });
          }
        }
        if (!generation?.error) setResponseError(targetId, message);
      } else if (isCurrentSubmission(clientId)) {
        recordDraftSubmission(generation ? { ...submission, pending: false } : null);
        if (!generation?.error) setActionError(message);
      }
    } finally {
      if (threadId) setSending(threadId, false);
    }
  }

  async function respondToApproval(threadId: string | undefined, id: string, decision: "accept" | "decline") {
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

  return {
    drafts, setDraft, approvalComments, setApprovalComment, sendingThreads, stoppingThreads, responseErrors,
    setResponseError, setSending, answeringApprovals, sendMessage, stopResponse, respondToApproval,
  };
}
