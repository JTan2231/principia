import type { AshtrayDraft, ChatTurn } from "./snapshots";
import { hasText } from "#src/shared/text";
import { currentActivity, mergeTurns } from "./conversation";
import { isGenerating, type useWorkspaceConnection } from "./use-workspace-connection";
import type { AppBridge } from "#src/shared/rpc";
import { useAshtrayReview } from "./ashtray-review";
import type { useChatDelivery } from "./use-chat-delivery";
import type { useChatFeeds } from "./use-chat-feeds";
import type { useChatSettings } from "./use-chat-settings";
import { useManagedCi } from "./use-managed-ci";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

interface ConversationLayoutResult {
  readonly canCompose: boolean;
  readonly isArchiveLanding: boolean;
  readonly isAshtray: boolean;
  readonly isNewChat: boolean;
  readonly isTranscript: boolean;
  readonly showComposer: boolean;
}

interface GenerationStatusResult {
  readonly active: boolean;
  readonly generating: boolean;
  readonly sendingDraft: boolean;
  readonly stopThreadId: string | null | undefined;
  readonly stopping: boolean;
  readonly unreachableChat: boolean;
}

interface ImplementationAccessResult {
  readonly canApproveAshtray: boolean;
  readonly canChooseAshtrayAccess: boolean;
  readonly implementationComplete: boolean;
  readonly implementationTurn: ChatTurn | undefined;
}

type ImplementationReviewResult = ReturnType<typeof implementationAccess> & {
  readonly ci: ReturnType<typeof useManagedCi>;
  readonly review: ReturnType<typeof useAshtrayReview>;
};

type WorkspaceConversationResult = ReturnType<typeof conversationLayout> & ReturnType<typeof generationStatus> & ReturnType<typeof useImplementationReview> & {
  readonly activityLabel: ReturnType<typeof currentActivity>;
  readonly anyGenerating: boolean;
  readonly ashtrayDraft: AshtrayDraft | null | undefined;
  readonly turns: ReturnType<typeof mergeTurns>;
};

type Connection = ReturnType<typeof useWorkspaceConnection>;
type Navigation = ReturnType<typeof useWorkspaceNavigation>;
type Feeds = ReturnType<typeof useChatFeeds>;
type Settings = ReturnType<typeof useChatSettings>;
type Delivery = ReturnType<typeof useChatDelivery>;

const conversationLayout = (navigation: Navigation, feeds: Feeds, settings: Settings, hasDraft: boolean, { ready, signedIn }: Connection)  : ConversationLayoutResult => {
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
    ashtray?.canRetrySave !== true && (!isAshtray || !hasText(selectedId) || Boolean(ashtray));
  return { canCompose, isArchiveLanding, isAshtray, isNewChat, isTranscript, showComposer };
};

const generationStatus = (connection: Connection, navigation: Navigation, feeds: Feeds, delivery: Delivery)  : GenerationStatusResult => {
  const { live, chat } = feeds;
const { selectedId, draftSubmission } = navigation;
const { sendingThreads, stoppingThreads } = delivery;
const sendingDraft = Boolean(draftSubmission?.pending);
const generating = isGenerating(live) || (hasText(selectedId) ? sendingThreads.has(selectedId) : sendingDraft);
const stopping = (hasText(live?.threadId) && stoppingThreads.has(live.threadId));
const stopThreadId = isGenerating(live) && live?.phase !== "saving" ? live?.threadId : null;
const unreachableChat = live?.phase === "unknown" && (hasText(selectedId) && hasText(chat.error));
const active = connection.generations.some(generation => isGenerating(generation)) || (sendingThreads.size > 0) || sendingDraft;
  return { active, generating, sendingDraft, stopThreadId, stopping, unreachableChat };
};

const implementationAccess = (
  { ready, signedIn }: Connection,
  { ashtray, implementationId, live }: Feeds,
  review: ReturnType<typeof useAshtrayReview>,
  { busy, generating, turns, permissions }: {
    readonly busy: boolean; readonly generating: boolean; readonly turns: ReturnType<typeof mergeTurns>; readonly permissions: Settings["permissionValue"];
  },
)  : ImplementationAccessResult => {
  const implementationTurn = hasText(implementationId)
    ? turns.find(turn => turn.messages.some(message => message.clientId === implementationId))
    : undefined;
const implementationComplete = implementationTurn?.status === "completed" &&
    (ashtray?.permissions ?? "read-only") !== "read-only";
const canChooseAshtrayAccess = ready && signedIn && !busy && !generating &&
    live?.phase !== "unknown" && implementationTurn?.status !== "inProgress" && !implementationComplete &&
    !review.revising && review.draftCanSubmit;
const canApproveAshtray = canChooseAshtrayAccess && permissions !== "read-only";
  return { canApproveAshtray, canChooseAshtrayAccess, implementationComplete, implementationTurn };
};

const useImplementationReview = ({ bridge, connection, navigation, feeds, settings, delivery, busy, generating, turns }: {
  readonly bridge: AppBridge;
  readonly connection: Connection;
  readonly navigation: Navigation;
  readonly feeds: Feeds;
  readonly settings: Settings;
  readonly delivery: Delivery;
  readonly busy: boolean;
  readonly generating: boolean;
  readonly turns: ReturnType<typeof mergeTurns>;
})  : ImplementationReviewResult => {
  const { appState, ready, signedIn } = connection;
const { selected, selectedId } = navigation;
const { implementationId, live, page, projectId } = feeds;
const review = useAshtrayReview({
    bridge, busy: busy || generating || live?.phase === "unknown", canReview: Boolean(selected && !selected.archived && !hasText(implementationId)), liveDraft: live?.ashtray?.draft, ready: ready && signedIn, reportError: delivery.setResponseError, revisions: appState.ashtrayRevisions, savedDraft: page?.ashtray?.draft, threadId: selectedId,
  });
const access = implementationAccess(connection, feeds, review, { busy, generating, permissions: settings.permissionValue, turns });
const ci = useManagedCi(bridge, ready, selectedId, projectId,
    selected?.archived !== true && !access.implementationComplete ? review.draft?.name : undefined);
  return { review, ...access, ci };
};

const useWorkspaceConversation = ({ bridge, connection, navigation, feeds, settings, delivery, busy }: {
  readonly bridge: AppBridge;
  readonly connection: Connection;
  readonly navigation: Navigation;
  readonly feeds: Feeds;
  readonly settings: Settings;
  readonly delivery: Delivery;
  readonly busy: boolean;
})  : WorkspaceConversationResult => {
  const { live, chat } = feeds;
const status = generationStatus(connection, navigation, feeds, delivery);
const turns = mergeTurns(chat.pages, live, connection.lateActivity);
const implementation = useImplementationReview({
    bridge, busy, connection, delivery, feeds, generating: status.generating, navigation, settings, turns,
  });
const { review } = implementation;
const ashtrayDraft = review.draft;
const layout = conversationLayout(navigation, feeds, settings, Boolean(ashtrayDraft), connection);
const activityLabel = currentActivity({
    ashtray: layout.isAshtray, generating: status.generating, implementing: Boolean(ashtrayDraft), live, review: review.controls,
  });
  return { ...layout, ...status, ...implementation, activityLabel, anyGenerating: status.active || review.anyRevising, ashtrayDraft, turns };
};

export { useWorkspaceConversation };
