import type { Connection, Navigation, Settings } from "./conversation-sources";
import { emptyDraft, hasDraftContent, submittedDraft } from "./message-draft";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppBridge } from "#src/shared/rpc";
import type { MessageDraft } from "./message-draft";
import { generationFor } from "./conversation";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { settleRequest } from "./settle-request";
import type { useWorkspaceActions } from "./use-workspace-actions";

interface StopResponseResult {
  readonly stopResponse: (threadId: string) => Promise<void>;
  readonly stoppingThreads: ReadonlySet<string>;
}

interface ChatDeliveryResult {
  readonly answeringApprovals: ReadonlySet<string>;
  readonly approvalComments: ReadonlyMap<string, string>;
  readonly clearDraft: (key: string) => void;
  readonly drafts: Readonly<Partial<Record<string, MessageDraft>>>;
  readonly respondToApproval: (threadId: string | null | undefined, id: string, decision: "accept" | "decline") => Promise<void>;
  readonly responseErrors: ReadonlyMap<string, string>;
  readonly sendMessage: (params: Readonly<Parameters<AppBridge["send"]>[0]>, key: string) => Promise<void>;
  readonly sendingThreads: ReadonlySet<string>;
  readonly setApprovalComment: (threadId: string, comments?: string) => void;
  readonly setDraft: (key: string, update: MessageDraft | ((previous: MessageDraft) => MessageDraft)) => void;
  readonly setResponseError: (threadId: string, error?: string) => void;
  readonly setSending: (id: string, pending: boolean) => void;
  readonly stopResponse: (threadId: string) => Promise<void>;
  readonly stoppingThreads: ReadonlySet<string>;
}

const withPending = (previous: ReadonlySet<string>, id: string, pending: boolean): ReadonlySet<string> => {
  const next = new Set(previous);
  if (pending) { next.add(id); }
  else { next.delete(id); }
  return next;
};

const withChatText = (previous: ReadonlyMap<string, string>, threadId: string, text?: string): ReadonlyMap<string, string> => {
  const next = new Map(previous);
  if (hasText(text)) { next.set(threadId, text); }
  else { next.delete(threadId); }
  return next;
};

const useStopResponse = (bridge: AppBridge, setResponseError: (threadId: string, error?: string) => void): StopResponseResult => {
  const [stoppingThreads, setStoppingThreads] = useState<ReadonlySet<string>>(() => new Set());
  const stopResponse = useCallback(async (threadId: string) => {
    if (stoppingThreads.has(threadId)) { return; }
    setStoppingThreads(previous => withPending(previous, threadId, true));
    setResponseError(threadId);
    await settleRequest(async () => {
      await bridge.stop({ threadId });
    }, (error) => {
      setResponseError(threadId, messageFor(error));
    }, () => {
      setStoppingThreads(previous => withPending(previous, threadId, false));
    });
  }, [bridge, setResponseError, stoppingThreads]);

  return { stopResponse, stoppingThreads };
};

interface DeliverySources {
  readonly bridge: AppBridge;
  readonly connection: Connection;
  readonly navigation: Navigation;
  readonly actions: ReturnType<typeof useWorkspaceActions>;
  readonly setOptions: Settings["setOptions"];
}
type Drafts = ChatDeliveryResult["drafts"];
const draftVideos = (draft?: MessageDraft): string[] => {
  const ids = [];
  for (const { video } of draft?.images ?? []) {
    if (video) { ids.push(video.id); }
  }
  return ids;
};

type HoldDraft = (draft: MessageDraft) => () => void;
const updateVideo = async (bridge: AppBridge, id: string, action: "holdVideo" | "releaseVideo"): Promise<void> => {
  try {
    await bridge[action]({ id });
  } catch {
    // Send validates the attachment again. Shutdown also releases abandoned drafts.
  }
};

const syncVideos = (bridge: AppBridge, held: Readonly<Set<string>>, current: ReadonlySet<string>): void => {
  for (const id of current) {
    if (!held.has(id)) {
      held.add(id);
      void updateVideo(bridge, id, "holdVideo");
    }
  }
  for (const id of held) {
    if (!current.has(id)) {
      held.delete(id);
      void updateVideo(bridge, id, "releaseVideo");
    }
  }
};

// Keep originals while the composer is empty during a send. A failed send can restore the draft.
const useDraftVideos = (bridge: AppBridge, drafts: Drafts): HoldDraft => {
  const held = useRef(new Set<string>());
  const sending = useRef(new Set<readonly string[]>());
  const [pending, setPending] = useState<readonly string[]>([]);
  const mounted = useRef(true);
  useEffect(() => {
    const current = Object.values(drafts).flatMap((draft) => draftVideos(draft));
    syncVideos(bridge, held.current, new Set([...current, ...pending]));
  }, [bridge, drafts, pending]);
  useEffect(() => {
    const videos = held.current;
    const active = sending.current;
    mounted.current = true;
    return (): void => {
      mounted.current = false;
      syncVideos(bridge, videos, new Set([...active].flat()));
    };
  }, [bridge]);
  return (draft) => {
    const ids = draftVideos(draft);
    const active = sending.current;
    active.add(ids);
    setPending([...active].flat());
    return () => {
      active.delete(ids);
      if (mounted.current) { setPending([...active].flat()); }
      else { syncVideos(bridge, held.current, new Set([...active].flat())); }
    };
  };
};

type DraftDelivery = Pick<ChatDeliveryResult, "clearDraft" | "drafts" | "setDraft" | "sendingThreads" | "setSending"> & {
  readonly holdDraft: HoldDraft;
  readonly setDrafts: React.Dispatch<React.SetStateAction<Drafts>>;
};
const useDraftDelivery = (bridge: AppBridge): DraftDelivery => {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [sendingThreads, setSendingThreads] = useState<ReadonlySet<string>>(() => new Set());
  const clearDraft = useCallback((key: string) => {
    setDrafts(previous => {
      if (!Object.hasOwn(previous, key)) { return previous; }
      return Object.fromEntries(Object.entries(previous).filter(([id]: readonly [string, MessageDraft | undefined]) => id !== key));
    });
  }, []);
  const setDraft: ChatDeliveryResult["setDraft"] = useCallback((key, update) => {
    setDrafts(previous => {
      if (typeof update === "function") { return { ...previous, [key]: update(previous[key] ?? emptyDraft) }; }
      return { ...previous, [key]: update };
    });
  }, []);

  const setSending = useCallback((id: string, pending: boolean) => {
    setSendingThreads(previous => withPending(previous, id, pending));
  }, []);

  return { clearDraft, drafts, holdDraft: useDraftVideos(bridge, drafts), sendingThreads, setDraft, setDrafts, setSending };
};
const useErrors = (): Pick<ChatDeliveryResult, "responseErrors" | "setResponseError"> => {
  const [responseErrors, setResponseErrors] = useState<ReadonlyMap<string, string>>(() => new Map());
  const setResponseError = useCallback((threadId: string, error?: string) => {
    setResponseErrors(previous => withChatText(previous, threadId, error));
  }, []);
  return { responseErrors, setResponseError };
};
const useApprovals = (bridge: AppBridge, setResponseError: ChatDeliveryResult["setResponseError"], setActionError: DeliverySources["actions"]["setActionError"]): Pick<ChatDeliveryResult, "answeringApprovals" | "respondToApproval" | "setApprovalComment" | "approvalComments"> => {
  const [approvalComments, setApprovalComments] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [answeringApprovals, setAnsweringApprovals] = useState<ReadonlySet<string>>(() => new Set());

  const setApprovalComment = useCallback((threadId: string, comments?: string) => {
    setApprovalComments(previous => withChatText(previous, threadId, comments));
  }, []);

  const respondToApproval = async (threadId: string | null | undefined, id: string, decision: "accept" | "decline"): Promise<void> => {
    setAnsweringApprovals(previous => withPending(previous, id, true));
    if (hasText(threadId)) { setResponseError(threadId); }
    else { setActionError(""); }
    await settleRequest(async () => {
      await bridge.respondToApproval({ decision, id });
    }, (error) => {
      if (hasText(threadId)) { setResponseError(threadId, messageFor(error)); }
      else { setActionError(messageFor(error)); }
    }, () => {
      setAnsweringApprovals(previous => withPending(previous, id, false));
    });
  };

  return { answeringApprovals, approvalComments, respondToApproval, setApprovalComment };
};
const clientIdWordCount = 4;

const restoreMessage = (params: Readonly<Parameters<AppBridge["send"]>[0]>, clientId: string, targetId?: string): MessageDraft => {
  const destination = targetId ?? params.draftDiscussion?.threadId ?? params.projectId;
  return {
    images: params.images,
    ...(destination?.startsWith("@") === true && { retry: { clientId, destination, text: params.text } }),
    text: params.text,
  };
};

const sendFromDraft = (
  { bridge, connection: { latestApp, refresh }, navigation: { startFirstSend, resolveFirstSend, failFirstSend }, actions: { setActionError }, setOptions }: DeliverySources,
  { holdDraft, setDrafts, setSending }: DraftDelivery, setResponseError: ChatDeliveryResult["setResponseError"],
): ChatDeliveryResult["sendMessage"] => {
  const recoverFirstSend = (targetId: string, { clientId, params: { effort, model, permissions, speed }, chat }: { readonly clientId: string; readonly params: Readonly<Parameters<AppBridge["send"]>[0]>; readonly chat?: Parameters<typeof resolveFirstSend>[2] }): void => {
    setOptions(targetId, { effort, model, permissions, speed });
    resolveFirstSend(clientId, targetId, chat);
    refresh(targetId);
  };
  const sendMessage = async (params: Readonly<Parameters<AppBridge["send"]>[0]>, key: string): Promise<void> => {
    const clientId = params.clientId ?? globalThis.crypto.getRandomValues(new Uint32Array(clientIdWordCount)).join("-");
    if (!hasText(params.threadId) && !startFirstSend(clientId, key)) { return; }
    const settleDraft = holdDraft(params);
    setActionError("");
    setResponseError(params.threadId ?? key);
    if (hasText(params.threadId)) {
      setSending(params.threadId, true);
    }
    setDrafts(previous => {
      if (submittedDraft(previous[key], params)) { return { ...previous, [key]: emptyDraft }; }
      return previous;
    });
    await settleRequest(async () => {
      const result = await bridge.send({ ...params, clientId });
      if (!hasText(params.threadId)) {
        resolveFirstSend(clientId, result.threadId, generationFor(latestApp.current, clientId)?.chat);
      }
      refresh(result.threadId);
    }, (error) => {
      const generation = generationFor(latestApp.current, clientId);
      const targetId = generation?.threadId ?? params.threadId;

      if (!hasText(targetId) && !failFirstSend(clientId, Boolean(generation))) { return; }
      setDrafts(previous => {
        if (hasDraftContent(previous[targetId ?? key] ?? emptyDraft)) { return previous; }
        return { ...previous, [targetId ?? key]: restoreMessage(params, clientId, targetId) };
      });
      if (hasText(targetId) && !hasText(params.threadId)) { recoverFirstSend(targetId, { chat: generation?.chat, clientId, params }); }
      if (!hasText(generation?.error)) { setResponseError(targetId ?? key, messageFor(error)); }
    }, () => {
      settleDraft();
      if (hasText(params.threadId)) { setSending(params.threadId, false); }
    });
  };

  return sendMessage;
};
const useReleaseComposerDrafts = (
  { tabs, isOpenComposer }: Navigation, { clearDraft }: DraftDelivery, { setResponseError }: ReturnType<typeof useErrors>,
): void => {
  const previous = useRef(tabs);
  useEffect(() => {
    for (const { id, view } of previous.current) {
      if ((view.kind === "composer" || view.kind === "first-send") && !isOpenComposer(id)) {
        clearDraft(id);
        setResponseError(id);
      }
    }
    previous.current = tabs;
  }, [clearDraft, isOpenComposer, setResponseError, tabs]);
};

const useChatDelivery = (sources: DeliverySources): ChatDeliveryResult => {
  const errors = useErrors();
  const drafts = useDraftDelivery(sources.bridge);
  useReleaseComposerDrafts(sources.navigation, drafts, errors);
  const stop = useStopResponse(sources.bridge, errors.setResponseError);
  const approvals = useApprovals(sources.bridge, errors.setResponseError, sources.actions.setActionError);
  const sendMessage = sendFromDraft(sources, drafts, errors.setResponseError);
  return { ...errors, ...drafts, ...stop, ...approvals, sendMessage };
};

export { useChatDelivery };
