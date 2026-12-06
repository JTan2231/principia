import type { AppBridge } from "../shared/rpc";
import { useAshtrayReview } from "./ashtray-review";
import { currentActivity, mergeTurns } from "./conversation";
import { useManagedCi } from "./use-managed-ci";
import { isGenerating } from "./use-workspace-connection";
import type { useChatDelivery } from "./use-chat-delivery";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useChatSettings } from "./use-chat-settings";
import type { useWorkspaceConnection } from "./use-workspace-connection";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type Connection = ReturnType<typeof useWorkspaceConnection>;
type Navigation = ReturnType<typeof useWorkspaceNavigation>;
type Feeds = ReturnType<typeof useChatFeeds>;
type Settings = ReturnType<typeof useChatSettings>;
type Delivery = ReturnType<typeof useChatDelivery>;

function conversationLayout(navigation: Navigation, feeds: Feeds, settings: Settings, hasDraft: boolean, { ready, signedIn }: Connection) {
  const { archived, selected, selectedId, draftSubmission } = navigation;
  const { activeChat, ashtray } = feeds;
  const { newChatDefaults, newChatType } = settings;
  const isAshtray = Boolean(ashtray) || (selected ? activeChat?.type === "ashtray" : newChatType === "ashtray");
  const isArchiveLanding = archived && !selected;
  const isNewChat = !selected && !draftSubmission && !isArchiveLanding;
  const isTranscript = !isNewChat && !isArchiveLanding;
  const canCompose = ready && signedIn && selected?.archived !== true && !isArchiveLanding &&
    !hasDraft && ashtray?.canRetrySave !== true && (selected ? Boolean(activeChat) : newChatDefaults !== null);
  const showComposer = !hasDraft && !isArchiveLanding && selected?.archived !== true &&
    ashtray?.canRetrySave !== true && (!isAshtray || !selectedId || Boolean(ashtray));
  return { isAshtray, isArchiveLanding, isNewChat, isTranscript, canCompose, showComposer };
}

function generationStatus(connection: Connection, navigation: Navigation, feeds: Feeds, delivery: Delivery) {
  const { live, chat } = feeds;
  const { selectedId, draftSubmission } = navigation;
  const { sendingThreads, stoppingThreads } = delivery;
  const sendingDraft = Boolean(draftSubmission?.pending);
  const generating = isGenerating(live) || (selectedId ? sendingThreads.has(selectedId) : sendingDraft);
  const stopping = Boolean(live?.threadId && stoppingThreads.has(live.threadId));
  const stopThreadId = isGenerating(live) && live?.phase !== "saving" ? live?.threadId : null;
  const unreachableChat = live?.phase === "unknown" && Boolean(selectedId && chat.error);
  const active = connection.generations.some(generation => isGenerating(generation)) || sendingThreads.size > 0 || sendingDraft;
  return { sendingDraft, generating, stopping, stopThreadId, unreachableChat, active };
}

function implementationAccess(
  { ready, signedIn }: Connection,
  { ashtray, implementationId, live }: Feeds,
  review: ReturnType<typeof useAshtrayReview>,
  { busy, generating, turns, permissions }: {
    busy: boolean; generating: boolean; turns: ReturnType<typeof mergeTurns>; permissions: Settings["permissionValue"];
  },
) {
  const implementationTurn = implementationId
    ? turns.find(turn => turn.messages.some(message => message.clientId === implementationId))
    : undefined;
  const implementationComplete = implementationTurn?.status === "completed" &&
    (ashtray?.permissions ?? "read-only") !== "read-only";
  const canChooseAshtrayAccess = ready && signedIn && !busy && !generating &&
    live?.phase !== "unknown" && implementationTurn?.status !== "inProgress" && !implementationComplete &&
    !review.revising && review.draftCanSubmit;
  const canApproveAshtray = canChooseAshtrayAccess && permissions !== "read-only";
  return { implementationTurn, implementationComplete, canChooseAshtrayAccess, canApproveAshtray };
}

function useImplementationReview({ bridge, connection, navigation, feeds, settings, delivery, busy, generating, turns }: {
  bridge: AppBridge;
  connection: Connection;
  navigation: Navigation;
  feeds: Feeds;
  settings: Settings;
  delivery: Delivery;
  busy: boolean;
  generating: boolean;
  turns: ReturnType<typeof mergeTurns>;
}) {
  const { appState, ready, signedIn } = connection;
  const { selected, selectedId } = navigation;
  const { implementationId, live, page, projectId } = feeds;
  const review = useAshtrayReview({
    bridge, revisions: appState.ashtrayRevisions, threadId: selectedId, savedDraft: page?.ashtray?.draft,
    liveDraft: live?.ashtray?.draft, canReview: Boolean(selected && !selected.archived && !implementationId),
    ready: ready && signedIn, busy: busy || generating || live?.phase === "unknown", reportError: delivery.setResponseError,
  });
  const access = implementationAccess(connection, feeds, review, { busy, generating, turns, permissions: settings.permissionValue });
  const ci = useManagedCi(bridge, ready, selectedId, projectId,
    selected?.archived !== true && !access.implementationComplete ? review.draft?.name : undefined);
  return { review, ...access, ci };
}

export function useWorkspaceConversation({ bridge, connection, navigation, feeds, settings, delivery, busy }: {
  bridge: AppBridge;
  connection: Connection;
  navigation: Navigation;
  feeds: Feeds;
  settings: Settings;
  delivery: Delivery;
  busy: boolean;
}) {
  const { live, chat } = feeds;
  const status = generationStatus(connection, navigation, feeds, delivery);
  const turns = mergeTurns(chat.pages, live, connection.lateActivity);
  const implementation = useImplementationReview({
    bridge, connection, navigation, feeds, settings, delivery, busy, generating: status.generating, turns,
  });
  const { review } = implementation;
  const ashtrayDraft = review.draft;
  const layout = conversationLayout(navigation, feeds, settings, Boolean(ashtrayDraft), connection);
  const activityLabel = currentActivity({
    live, generating: status.generating, ashtray: layout.isAshtray, implementing: Boolean(ashtrayDraft), review: review.controls,
  });
  return { ...layout, ...status, ...implementation, ashtrayDraft, turns, activityLabel, anyGenerating: status.active || review.anyRevising };
}
