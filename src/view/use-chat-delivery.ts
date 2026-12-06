import { hasText } from "#src/shared/text";
import { generationFor, type useWorkspaceConnection } from "./use-workspace-connection";
import { useCallback, useState } from "react";
import type { AppBridge, AppRequests } from "#src/shared/rpc";
import { messageFor } from "./feed";
import type { useChatSettings } from "./use-chat-settings";
import type { useWorkspaceActions } from "./use-workspace-actions";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

const clientIdWords = 4;

interface StopResponseResult {
  readonly stopResponse: (threadId: string) => Promise<void>;
  readonly stoppingThreads: ReadonlySet<string>;
}

interface ChatDeliveryResult {
  readonly answeringApprovals: ReadonlySet<string>;
  readonly approvalComments: ReadonlyMap<string, string>;
  readonly drafts: Readonly<Partial<Record<string, string>>>;
  readonly respondToApproval: (threadId: string | undefined, id: string, decision: "accept" | "decline") => Promise<void>;
  readonly responseErrors: ReadonlyMap<string, string>;
  readonly sendMessage: (params: AppRequests["send"]["params"], key: string) => Promise<void>;
  readonly sendingThreads: ReadonlySet<string>;
  readonly setApprovalComment: (threadId: string, comments?: string) => void;
  readonly setDraft: (key: string, text: string) => void;
  readonly setResponseError: (threadId: string, error?: string) => void;
  readonly setSending: (id: string, pending: boolean) => void;
  readonly stopResponse: (threadId: string) => Promise<void>;
  readonly stoppingThreads: ReadonlySet<string>;
}

const withPending = (previous: ReadonlySet<string>, id: string, pending: boolean) : ReadonlySet<string> => {
  const next = new Set(previous);
  if (pending) {next.add(id);}
  else {next.delete(id);}
  return next;
};

const withChatText = (previous: ReadonlyMap<string, string>, threadId: string, text?: string) : ReadonlyMap<string, string> => {
  const next = new Map(previous);
  if (hasText(text)) {next.set(threadId, text);}
  else {next.delete(threadId);}
  return next;
};

const useStopResponse = (bridge: AppBridge, setResponseError: (threadId: string, error?: string) => void)  : StopResponseResult => {
  const [stoppingThreads, setStoppingThreads] = useState<ReadonlySet<string>>(() => new Set());
const stopResponse = useCallback(async (threadId: string) => {
    if (stoppingThreads.has(threadId)) {return;}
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

  return { stopResponse, stoppingThreads };
};

const useChatDelivery = (
  bridge: AppBridge,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
  actions: ReturnType<typeof useWorkspaceActions>,
  setOptions: ReturnType<typeof useChatSettings>["setOptions"],
)  : ChatDeliveryResult => {
  const { latestApp, refresh } = connection;
const { isCurrentSubmission, recordDraftSubmission, selectChat } = navigation;
const { setActionError } = actions;
const [drafts, setDrafts] = useState<Readonly<Partial<Record<string, string>>>>({});
const [approvalComments, setApprovalComments] = useState<ReadonlyMap<string, string>>(() => new Map());
const [sendingThreads, setSendingThreads] = useState<ReadonlySet<string>>(() => new Set());
const [responseErrors, setResponseErrors] = useState<ReadonlyMap<string, string>>(() => new Map());
const setResponseError = useCallback((threadId: string, error?: string) => {
    setResponseErrors(previous => withChatText(previous, threadId, error));
  }, []);
const { stoppingThreads, stopResponse } = useStopResponse(bridge, setResponseError);
const [answeringApprovals, setAnsweringApprovals] = useState<ReadonlySet<string>>(() => new Set());

  const setDraft = (key: string, text: string) : void => {
    setDrafts(previous => ({ ...previous, [key]: text }));
  };

  const setApprovalComment = useCallback((threadId: string, comments?: string) => {
    setApprovalComments(previous => withChatText(previous, threadId, comments));
  }, []);
const setSending = useCallback((id: string, pending: boolean) => {
    setSendingThreads(previous => withPending(previous, id, pending));
  }, []);

  const sendMessage = async (params: AppRequests["send"]["params"], key: string) : Promise<void> => {
    const { threadId, projectId: folderId, text, model, effort, permissions } = params;
const clientId = globalThis.crypto.getRandomValues(new Uint32Array(clientIdWords)).join("-");
const submission = { clientId, pending: true, projectId: folderId };
    setActionError(null);
    if (hasText(threadId)) {
      setResponseError(threadId);
      setSending(threadId, true);
    } else {
      recordDraftSubmission(submission);
    }
    setDrafts(previous => previous[key] === text ? { ...previous, [key]: "" } : previous);
    try {
      const result = await bridge.send({ ...params, clientId });
      if (!hasText(threadId) && isCurrentSubmission(clientId)) {
        selectChat({
          archived: false, id: result.threadId, projectId: folderId, summary: generationFor(latestApp.current, clientId)?.chat,
        });
      }
      refresh(result.threadId);
    } catch (error) {
      const generation = generationFor(latestApp.current, clientId);
const targetId = generation?.threadId ?? threadId;
const targetKey = targetId ?? key;
const message = messageFor(error);
      setDrafts(previous => hasText(previous[targetKey]) ? previous : { ...previous, [targetKey]: text });
      if (hasText(targetId)) {
        if (!hasText(threadId)) {
          setOptions(targetId, { effort, model, permissions });
          if (isCurrentSubmission(clientId)) {
            selectChat({ archived: false, id: targetId, projectId: folderId, summary: generation?.chat });
          }
        }
        if (!hasText(generation?.error)) {setResponseError(targetId, message);}
      } else if (isCurrentSubmission(clientId)) {
        recordDraftSubmission(generation ? { ...submission, pending: false } : null);
        if (!hasText(generation?.error)) {setActionError(message);}
      }
    } finally {
      if (hasText(threadId)) {setSending(threadId, false);}
    }
  };

  const respondToApproval = async (threadId: string | undefined, id: string, decision: "accept" | "decline") : Promise<void> => {
    setAnsweringApprovals(previous => withPending(previous, id, true));
    if (hasText(threadId)) {setResponseError(threadId);}
    else {setActionError(null);}
    try {
      await bridge.respondToApproval({ decision, id });
    } catch (error) {
      if (hasText(threadId)) {setResponseError(threadId, messageFor(error));}
      else {setActionError(messageFor(error));}
    } finally {
      setAnsweringApprovals(previous => withPending(previous, id, false));
    }
  };

  return {
    answeringApprovals, approvalComments, drafts, respondToApproval, responseErrors, sendMessage, sendingThreads, setApprovalComment, setDraft, setResponseError, setSending, stopResponse, stoppingThreads,
  };
};

export { useChatDelivery };
