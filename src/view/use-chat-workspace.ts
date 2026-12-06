import type { Generation } from "./snapshots";
import { hasText } from "#src/shared/text";
import type { AppBridge } from "#src/shared/rpc";
import { useWorkspaceNavigation, useWorkspaceViewport } from "./use-workspace-navigation";
import { useChatDelivery } from "./use-chat-delivery";
import { useChatFeeds } from "./use-chat-feeds";
import { useChatSettings } from "./use-chat-settings";
import { useEffect } from "react";
import { useWorkspaceActions } from "./use-workspace-actions";
import { useWorkspaceConnection } from "./use-workspace-connection";
import { useWorkspaceConversation } from "./use-workspace-conversation";

interface ChatWorkspaceResult {
  readonly actions: ReturnType<typeof useWorkspaceActions>;
  readonly bridge: AppBridge;
  readonly connection: ReturnType<typeof useWorkspaceConnection>;
  readonly conversation: ReturnType<typeof useWorkspaceConversation>;
  readonly delivery: ReturnType<typeof useChatDelivery>;
  readonly feeds: ReturnType<typeof useChatFeeds>;
  readonly navigation: ReturnType<typeof useWorkspaceNavigation>;
  readonly settings: ReturnType<typeof useChatSettings>;
  readonly viewport: ReturnType<typeof useWorkspaceViewport>;
}

const useWorkspaceLayout = (
  viewport: ReturnType<typeof useWorkspaceViewport>,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
  feeds: ReturnType<typeof useChatFeeds>,
  { conversation, draft }: { readonly conversation: ReturnType<typeof useWorkspaceConversation>; readonly draft: string },
) : void => {
  const { sizeComposer, restorePosition } = viewport;
const { lateActivity } = connection;
const { draftKey, selectedId } = navigation;
const { chat, live } = feeds;
const { canCompose, activityLabel, review, sendingDraft } = conversation;
const { busy, pages } = chat;
const {revision} = review.controls;

  useEffect(() => {
    sizeComposer();
  }, [canCompose, draft, draftKey, sizeComposer]);

  useEffect(() => {
    restorePosition(busy);
  }, [activityLabel, busy, lateActivity, live, pages, restorePosition, revision, selectedId, sendingDraft]);
};

const useDraftChatSelection = (
  { draftSubmission, isCurrentSubmission, selectChat }: ReturnType<typeof useWorkspaceNavigation>,
  draftGeneration: Generation | null,
) : void => {
  useEffect(() => {
    const threadId = draftGeneration?.threadId;
    if (draftGeneration && hasText(threadId) && draftSubmission && isCurrentSubmission(draftSubmission.clientId)) {
      selectChat({ archived: false, id: threadId, projectId: draftSubmission.projectId, summary: draftGeneration.chat });
    }
  }, [draftGeneration, draftSubmission, isCurrentSubmission, selectChat]);
};

const useChatWorkspace = (bridge: AppBridge)  : ChatWorkspaceResult => {
  const connection = useWorkspaceConnection(bridge);
const actions = useWorkspaceActions(bridge);
const viewport = useWorkspaceViewport();
const navigation = useWorkspaceNavigation(connection, viewport, actions.setActionError);
const feeds = useChatFeeds(bridge, connection, navigation);
const settings = useChatSettings({
    account: connection.appState.account, activeChat: feeds.activeChat, ashtrayPermissions: feeds.ashtray?.permissions, bridge, ready: connection.ready, recoveredOptions: navigation.recoveredOptions, selectedId: navigation.selectedId, setRecoveredOptions: navigation.setRecoveredOptions, signedIn: connection.signedIn,
  });
const delivery = useChatDelivery(bridge, connection, navigation, actions, settings.setOptions);
const conversation = useWorkspaceConversation({ bridge, busy: actions.busy, connection, delivery, feeds, navigation, settings });
  useWorkspaceLayout(viewport, connection, navigation, feeds, {
    conversation, draft: delivery.drafts[navigation.draftKey] ?? "",
  });
  useDraftChatSelection(navigation, feeds.draftGeneration);
  return { actions, bridge, connection, conversation, delivery, feeds, navigation, settings, viewport };
};

type ChatWorkspace = ReturnType<typeof useChatWorkspace>;

export { useChatWorkspace, type ChatWorkspace };
