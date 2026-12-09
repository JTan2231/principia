import type { AppBridge, ChatType } from "#src/shared/rpc";
import type { AshtrayDraft, AshtrayObservation, ChatTurn } from "./snapshots";
import type { Connection, ConversationSources, Delivery, Feeds, Navigation, Settings } from "./conversation-sources";
import { currentActivity, mergeTurns } from "./conversation";
import { hasText } from "#src/shared/text";
import { isGenerating } from "./use-workspace-connection";
import { useAshtrayReview } from "./ashtray-review";
import { useManagedCi } from "./use-managed-ci";

interface ImplementationAccessResult {
  readonly canApproveAshtray: boolean;
  readonly canChooseAshtrayAccess: boolean;
  readonly implementationComplete: boolean;
  readonly implementationTurn: ChatTurn | undefined;
}

type WorkspaceConversationResult = ReturnType<typeof conversationLayout> &
  ReturnType<typeof generationStatus> &
  ReturnType<typeof useImplementationReview> & {
    readonly activityGrouped: boolean;
    readonly activityLabel: string;
    readonly anyGenerating: boolean;
    readonly ashtrayDraft: AshtrayDraft | null | undefined;
    readonly ashtrayObservation?: AshtrayObservation;
    readonly turns: ReturnType<typeof mergeTurns>;
  };

interface ConversationLayoutResult {
  readonly canCompose: boolean;
  readonly chatType: ChatType;
  readonly hasSavedAshtray: boolean;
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

type ImplementationReviewResult = ReturnType<typeof implementationAccess> & {
  readonly ci: ReturnType<typeof useManagedCi>;
  readonly review: ReturnType<typeof useAshtrayReview>;
};

const conversationLayout = (
  {
    navigation: { view, selected, selectedId },
    feeds: { activeChat, ashtray },
    settings: { newChatReady, newChatType },
    connection: { ready, signedIn },
  }: ConversationSources,
  hasSavedAshtray: boolean
): ConversationLayoutResult => {
  let chatType = newChatType;
  if (ashtray) { chatType = ashtray.type ?? "ashtray"; }
  else if (selected) { chatType = activeChat?.type ?? "chat"; }
  const isAshtray = chatType !== "chat";
  const isNewChat = view.kind === "composer";
  const isTranscript = view.kind === "first-send" || view.kind === "chat";
  const canCompose =
    ready &&
    signedIn &&
    !hasSavedAshtray &&
    ashtray?.canRetrySave !== true &&
    ((Boolean(selected) && Boolean(activeChat)) || (!selected && newChatReady));
  const showComposer =
    !hasSavedAshtray && ashtray?.canRetrySave !== true && (!isAshtray || !hasText(selectedId) || Boolean(ashtray));
  return { canCompose, chatType, hasSavedAshtray, isAshtray, isNewChat, isTranscript, showComposer };
};

const generationStatus = ({
  connection,
  navigation: { selectedId, submission, tabs },
  feeds: { live, chat },
  delivery: { sendingThreads, stoppingThreads },
}: ConversationSources): GenerationStatusResult => {
  const sendingDraft = submission?.pending === true;
  const generating =
    isGenerating(live) ||
    (hasText(selectedId) && sendingThreads.has(selectedId)) ||
    (!hasText(selectedId) && sendingDraft);
  const stopping = hasText(live?.threadId) && stoppingThreads.has(live.threadId);
  let stopThreadId = "";
  if (isGenerating(live) && live?.phase !== "saving") {
    stopThreadId = live?.threadId ?? "";
  }
  const unreachableChat = live?.phase === "unknown" && Boolean(hasText(selectedId) && chat.error);
  const active =
    connection.generations.some((generation) => isGenerating(generation)) || sendingThreads.size > 0 ||
    tabs.some(({ view }) => view.kind === "first-send" && view.pending);
  return { active, generating, sendingDraft, stopThreadId, stopping, unreachableChat };
};

const implementationAccess = (
  {
    connection: { ready, signedIn },
    feeds: { ashtray, implementationId, live },
  }: Pick<ConversationSources, "connection" | "feeds">,
  review: ReturnType<typeof useAshtrayReview>,
  {
    busy,
    generating,
    turns,
    permissions,
  }: {
    readonly busy: boolean;
    readonly generating: boolean;
    readonly turns: ReturnType<typeof mergeTurns>;
    readonly permissions: Settings["permissionValue"];
  }
): ImplementationAccessResult => {
  const implementationTurn = turns.find(
    (turn) => hasText(implementationId) && turn.messages.some((message) => message.clientId === implementationId)
  );
  const implementationComplete =
    implementationTurn?.status === "completed" && (ashtray?.permissions ?? "read-only") !== "read-only";
  const canChooseAshtrayAccess =
    ready &&
    signedIn &&
    !busy &&
    !generating &&
    live?.phase !== "unknown" &&
    implementationTurn?.status !== "inProgress" &&
    !implementationComplete &&
    !review.revising &&
    Boolean(review.draft) &&
    review.draftCanSubmit;
  const canApproveAshtray = canChooseAshtrayAccess && permissions !== "read-only";
  return { canApproveAshtray, canChooseAshtrayAccess, implementationComplete, implementationTurn };
};

const useImplementationReview = ({
  bridge,
  connection,
  navigation,
  feeds,
  settings,
  delivery,
  busy,
  generating,
  turns,
}: {
  readonly bridge: AppBridge;
  readonly connection: Connection;
  readonly navigation: Navigation;
  readonly feeds: Feeds;
  readonly settings: Settings;
  readonly delivery: Delivery;
  readonly busy: boolean;
  readonly generating: boolean;
  readonly turns: ReturnType<typeof mergeTurns>;
}): ImplementationReviewResult => {
  const { appState, ready, signedIn } = connection;
  const { selected, selectedId } = navigation;
  const { activeChat, ashtray, implementationId, live, page, projectId } = feeds;
  const review = useAshtrayReview({
    bridge,
    busy: busy || generating || live?.phase === "unknown",
    canReview: (ashtray?.type ?? activeChat?.type) !== "ashtray-observation" && Boolean(selected && !hasText(implementationId)),
    liveDraft: live?.ashtray?.draft,
    ready: ready && signedIn,
    reportError: delivery.setResponseError,
    revisions: appState.ashtrayRevisions,
    savedDraft: page?.ashtray?.draft,
    threadId: selectedId,
  });
  const access = implementationAccess({ connection, feeds }, review, {
    busy,
    generating,
    permissions: settings.permissionValue,
    turns,
  });
  const ci = useManagedCi(bridge, {
    draftName: review.draft?.name,
    implementationComplete: access.implementationComplete,
    projectId,
    ready,
    threadId: selectedId,
  });
  return { review, ...access, ci };
};

const useWorkspaceConversation = (sources: {
  readonly bridge: AppBridge;
  readonly connection: Connection;
  readonly navigation: Navigation;
  readonly feeds: Feeds;
  readonly settings: Settings;
  readonly delivery: Delivery;
  readonly busy: boolean;
}): WorkspaceConversationResult => {
  const { navigation, feeds } = sources;
  const { live, chat } = feeds;
  const status = generationStatus(sources);
  const turns = mergeTurns(chat.pages, live, navigation.lateActivity);
  const implementation = useImplementationReview({
    ...sources,
    generating: status.generating,
    turns,
  });
  const ashtrayDraft = implementation.review.draft;
  const ashtrayObservation = live?.ashtray?.observation ?? feeds.page?.ashtray?.observation;
  const layout = conversationLayout(sources, Boolean(ashtrayDraft ?? ashtrayObservation));
  const { label: activityLabel, grouped: activityGrouped = false } = currentActivity({
    chatType: layout.chatType,
    generating: status.generating,
    implementing: Boolean(ashtrayDraft),
    live,
    review: implementation.review.controls,
    turns,
  });
  return {
    ...layout,
    ...status,
    ...implementation,
    activityGrouped,
    activityLabel,
    anyGenerating: status.active || implementation.review.anyRevising,
    ashtrayDraft,
    ashtrayObservation,
    turns,
  };
};

export { useWorkspaceConversation };
