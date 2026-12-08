import { useCallback, useEffect } from "react";
import { useWorkspaceNavigation, useWorkspaceViewport } from "./use-workspace-navigation";
import type { AppBridge } from "#src/shared/rpc";
import { useChatDelivery } from "./use-chat-delivery";
import { useChatFeeds } from "./use-chat-feeds";
import { useChatSettings } from "./use-chat-settings";
import { useWorkspaceActions } from "./use-workspace-actions";
import { useWorkspaceConnection } from "./use-workspace-connection";
import { useWorkspaceConversation } from "./use-workspace-conversation";

interface ChatWorkspaceResult {
  readonly actions: ReturnType<typeof useWorkspaceActions>;
  readonly bridge: AppBridge;
  readonly connection: ReturnType<typeof useWorkspaceConnection>;
  readonly conversation: ReturnType<typeof useWorkspaceConversation>;
  readonly discussionSourceId?: string;
  readonly delivery: ReturnType<typeof useChatDelivery>;
  readonly feeds: ReturnType<typeof useChatFeeds>;
  readonly navigation: ReturnType<typeof useWorkspaceNavigation>;
  readonly removeDeletedChat: (id: string) => void;
  readonly settings: ReturnType<typeof useChatSettings>;
  readonly viewport: ReturnType<typeof useWorkspaceViewport>;
}

const useWorkspaceLayout = ({
  viewport,
  navigation,
  feeds,
  conversation,
  draft,
  visible,
}: Pick<ChatWorkspaceResult, "viewport" | "navigation" | "feeds" | "conversation"> & {
  readonly draft: string;
  readonly visible: boolean;
}): void => {
  const { sizeComposer, restorePosition } = viewport;
  const { draftKey, selectedId, lateActivity } = navigation;
  const { chat, live } = feeds;
  const { canCompose, activityGrouped, activityLabel, review, sendingDraft } = conversation;
  const { busy, pages } = chat;
  const { revision } = review.controls;

  useEffect(() => {
    if (visible) { sizeComposer(); }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Remeasure the text area after its text or mount changes.
  }, [canCompose, draft, draftKey, sizeComposer, visible]);

  useEffect(() => {
    if (visible) { restorePosition(busy); }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Restore scrolling after the transcript content changes.
  }, [activityGrouped, activityLabel, busy, lateActivity, live, pages, restorePosition, revision, selectedId, sendingDraft, visible]);
};

interface WorkspaceOptions {
  readonly discussionSourceId?: string;
  readonly visible?: boolean;
}

const useDeletedChats = ({
  bridge,
  conversation: { review: { clearComments } },
  delivery: { clearDraft, setApprovalComment, setResponseError },
  feeds: { removeFromHistory },
  navigation: { closeChat },
  settings: { setOptions },
}: Pick<ChatWorkspaceResult, "bridge" | "conversation" | "delivery" | "feeds" | "navigation" | "settings">): ChatWorkspaceResult["removeDeletedChat"] => {
  const removeDeletedChat = useCallback((id: string) => {
    removeFromHistory(id);
    closeChat(id);
    clearDraft(id);
    setApprovalComment(id);
    clearComments(id);
    setOptions(id);
    setResponseError(id);
  }, [clearComments, clearDraft, closeChat, removeFromHistory, setApprovalComment, setOptions, setResponseError]);
  useEffect(() => bridge.subscribe(event => {
    if (event.type === "chatDeleted") { removeDeletedChat(event.threadId); }
  }), [bridge, removeDeletedChat]);
  return removeDeletedChat;
};

const useChatWorkspace = (
  bridge: AppBridge,
  { discussionSourceId, visible = true }: WorkspaceOptions = {},
): ChatWorkspaceResult => {
  const actions = useWorkspaceActions(bridge);
  const viewport = useWorkspaceViewport();
  const navigation = useWorkspaceNavigation(viewport, actions.setActionError);
  const connection = useWorkspaceConnection(bridge, navigation);
  const feeds = useChatFeeds(bridge, connection, navigation);
  const settings = useChatSettings({
    account: connection.appState.account,
    activeChat: feeds.activeChat,
    ashtrayPermissions: feeds.ashtray?.permissions,
    ashtrayType: feeds.ashtray?.type,
    bridge,
    composerProjectId: navigation.composerProjectId,
    discussion: Boolean(discussionSourceId),
    ready: connection.ready,
    recoveredOptions: navigation.recoveredOptions,
    selectedId: navigation.selectedId,
    signedIn: connection.signedIn,
    updateRecoveredOptions: navigation.updateRecoveredOptions,
  });
  const delivery = useChatDelivery({ actions, bridge, connection, navigation, setOptions: settings.setOptions });
  const conversation = useWorkspaceConversation({
    bridge,
    busy: actions.busy,
    connection,
    delivery,
    feeds,
    navigation,
    settings,
  });
  useWorkspaceLayout({
    conversation,
    draft: delivery.drafts[navigation.draftKey]?.text ?? "",
    feeds,
    navigation,
    viewport,
    visible: visible && navigation.surface === "chat",
  });
  return {
    actions, bridge, connection, conversation, delivery, discussionSourceId, feeds, navigation,
    removeDeletedChat: useDeletedChats({ bridge, conversation, delivery, feeds, navigation, settings }),
    settings, viewport,
  };
};

type ChatWorkspace = ReturnType<typeof useChatWorkspace>;

export { type ChatWorkspace, useChatWorkspace };
