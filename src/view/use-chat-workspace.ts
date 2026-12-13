import { useCallback, useEffect, useRef } from "react";
import { useWorkspaceNavigation, useWorkspaceViewport } from "./use-workspace-navigation";
import type { AppBridge } from "#src/shared/rpc";
import { useChatDelivery } from "./use-chat-delivery";
import { useChatFeeds } from "./use-chat-feeds";
import { useChatSettings } from "./use-chat-settings";
import { useTarget } from "#devices/view";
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
  readonly stagingKeys: React.RefObject<Set<string>>;
  readonly visible: boolean;
  readonly viewport: ReturnType<typeof useWorkspaceViewport>;
}

interface WorkspaceOptions {
  readonly discussionSourceId?: string;
  readonly visible?: boolean;
}

// Preparation can outlive a tab switch. A deleted chat or disposed discussion ends its pending work.
const useStagingKeys = (bridge: AppBridge): ChatWorkspaceResult["stagingKeys"] => {
  const keys = useRef(new Set<string>());
  useEffect(() => {
    const { current } = keys;
    const unsubscribe = bridge.subscribe(event => {
      if (event.type === "chatDeleted") { current.delete(event.threadId); }
    });
    return (): void => { unsubscribe(); current.clear(); };
  }, [bridge]);
  return keys;
};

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

const useWorkspaceFeeds = (
  bridge: AppBridge, connection: ChatWorkspaceResult["connection"], navigation: ChatWorkspaceResult["navigation"],
): ChatWorkspaceResult["feeds"] => {
  const feeds = useChatFeeds(bridge, connection, navigation);
  const { rememberChat } = navigation;
  const loadedChat = feeds.page?.chat;
  useEffect(() => {
    if (loadedChat) { rememberChat(loadedChat); }
  }, [loadedChat, rememberChat]);
  return feeds;
};

const useWorkspaceSettings = ({
  bridge, connection, discussionSourceId, feeds, navigation,
}: Pick<ChatWorkspaceResult, "bridge" | "connection" | "discussionSourceId" | "feeds" | "navigation">): { readonly settings: ChatWorkspaceResult["settings"]; readonly target: ReturnType<typeof useTarget> } => {
  const target = useTarget(bridge, navigation.selectedId ?? discussionSourceId ?? navigation.composerProjectId);
  const settings = useChatSettings({
    account: connection.appState.account,
    activeChat: feeds.activeChat,
    ashtrayPermissions: feeds.ashtray?.permissions,
    ashtrayType: feeds.ashtray?.type,
    bridge: target.settings,
    ...(navigation.view.kind === "composer" && { composerKey: navigation.draftKey }),
    composerOptions: navigation.composerOptions,
    composerType: navigation.composerType,
    discussion: Boolean(discussionSourceId),
    ready: connection.ready && target.ready,
    recoveredOptions: navigation.recoveredOptions,
    selectedId: navigation.selectedId,
    setComposerOptions: navigation.setComposerOptions,
    signedIn: connection.signedIn,
    updateRecoveredOptions: navigation.updateRecoveredOptions,
  });
  return { settings: target.limit(settings), target };
};

const useChatWorkspace = (
  bridge: AppBridge,
  { discussionSourceId, visible = true }: WorkspaceOptions = {},
): ChatWorkspaceResult => {
  const actions = useWorkspaceActions(bridge);
  const composer = useRef<HTMLTextAreaElement>(null);
  const navigation = useWorkspaceNavigation(composer, actions.setActionError, Boolean(discussionSourceId));
  const viewport = useWorkspaceViewport(composer, navigation.position.transcript);
  const connection = useWorkspaceConnection(bridge, navigation);
  const feeds = useWorkspaceFeeds(bridge, connection, navigation);
  const { settings, target } = useWorkspaceSettings({ bridge, connection, discussionSourceId, feeds, navigation });
  const delivery = useChatDelivery({ actions, bridge, connection, navigation, setOptions: settings.setOptions });
  const conversation = useWorkspaceConversation({
    bridge,
    busy: actions.busy,
    connection: { ...connection, signedIn: connection.signedIn && target.ready },
    delivery,
    feeds,
    navigation,
    settings,
  });
  return {
    actions, bridge, connection, conversation, delivery, discussionSourceId, feeds, navigation,
    removeDeletedChat: useDeletedChats({ bridge, conversation, delivery, feeds, navigation, settings }),
    settings, stagingKeys: useStagingKeys(bridge), viewport, visible: visible && navigation.surface === "chat",
  };
};

type ChatWorkspace = ReturnType<typeof useChatWorkspace>;

export { type ChatWorkspace, useChatWorkspace };
