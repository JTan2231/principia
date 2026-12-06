import { useEffect } from "react";
import type { AppBridge, Generation } from "../shared/rpc";
import { useChatDelivery } from "./use-chat-delivery";
import { useChatFeeds } from "./use-chat-feeds";
import { useChatSettings } from "./use-chat-settings";
import { useWorkspaceActions } from "./use-workspace-actions";
import { useWorkspaceConnection } from "./use-workspace-connection";
import { useWorkspaceConversation } from "./use-workspace-conversation";
import { useWorkspaceNavigation, useWorkspaceViewport } from "./use-workspace-navigation";

function useWorkspaceLayout(
  viewport: ReturnType<typeof useWorkspaceViewport>,
  connection: ReturnType<typeof useWorkspaceConnection>,
  navigation: ReturnType<typeof useWorkspaceNavigation>,
  feeds: ReturnType<typeof useChatFeeds>,
  { conversation, draft }: { conversation: ReturnType<typeof useWorkspaceConversation>; draft: string },
) {
  const { sizeComposer, restorePosition } = viewport;
  const { lateActivity } = connection;
  const { draftKey, selectedId } = navigation;
  const { chat, live } = feeds;
  const { canCompose, activityLabel, review, sendingDraft } = conversation;
  const { busy, pages } = chat;
  const revision = review.controls.revision;

  useEffect(() => {
    sizeComposer();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Remeasure after replacing or resizing the composer.
  }, [canCompose, draft, draftKey, sizeComposer]);

  useEffect(() => {
    restorePosition(busy);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Restore scrolling after changes to the rendered transcript.
  }, [activityLabel, busy, lateActivity, live, pages, restorePosition, revision, selectedId, sendingDraft]);
}

function useDraftChatSelection(
  { draftSubmission, isCurrentSubmission, selectChat }: ReturnType<typeof useWorkspaceNavigation>,
  draftGeneration: Generation | null,
) {
  useEffect(() => {
    const threadId = draftGeneration?.threadId;
    if (threadId && draftSubmission && isCurrentSubmission(draftSubmission.clientId)) {
      selectChat({ id: threadId, archived: false, summary: draftGeneration.chat, projectId: draftSubmission.projectId });
    }
  }, [draftGeneration, draftSubmission, isCurrentSubmission, selectChat]);
}

export function useChatWorkspace(bridge: AppBridge) {
  const connection = useWorkspaceConnection(bridge);
  const actions = useWorkspaceActions(bridge);
  const viewport = useWorkspaceViewport();
  const navigation = useWorkspaceNavigation(connection, viewport, actions.setActionError);
  const feeds = useChatFeeds(bridge, connection, navigation);
  const settings = useChatSettings({
    bridge, account: connection.appState.account, ready: connection.ready, signedIn: connection.signedIn,
    selectedId: navigation.selectedId, activeChat: feeds.activeChat, ashtrayPermissions: feeds.ashtray?.permissions,
    recoveredOptions: navigation.recoveredOptions, setRecoveredOptions: navigation.setRecoveredOptions,
  });
  const delivery = useChatDelivery(bridge, connection, navigation, actions, settings.setOptions);
  const conversation = useWorkspaceConversation({ bridge, connection, navigation, feeds, settings, delivery, busy: actions.busy });
  useWorkspaceLayout(viewport, connection, navigation, feeds, {
    conversation, draft: delivery.drafts[navigation.draftKey] ?? "",
  });
  useDraftChatSelection(navigation, feeds.draftGeneration);
  return { bridge, connection, actions, viewport, navigation, feeds, settings, delivery, conversation };
}

export type ChatWorkspace = ReturnType<typeof useChatWorkspace>;
