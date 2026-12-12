import type { AppBridge } from "#src/shared/rpc";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { MessageDraft } from "./message-draft";
import { conversationOptions } from "./message-options";
import { hasText } from "#src/shared/text";
import { retryId } from "./message-draft";

const modelOptions = (
  { modelValue, modelOverride, effortValue, pendingEffort, selectedModel, speedOverride, speedValue }: ChatWorkspace["settings"],
  selected: boolean
): ReturnType<typeof conversationOptions> => {
  if (!selected) { return conversationOptions(modelValue, effortValue, speedValue); }
  let effort = pendingEffort;
  if (selectedModel) { effort = effortValue; }
  return conversationOptions(modelOverride, effort, speedOverride);
};

const composerMessage = (
  { discussionSourceId, navigation, settings }: Pick<ChatWorkspace, "discussionSourceId" | "navigation" | "settings">,
  { text, images, retry }: MessageDraft
): Parameters<AppBridge["send"]>[0] => {
  const { selected, composerProjectId } = navigation;
  const previous = retryId(retry, text, selected?.id ?? discussionSourceId ?? composerProjectId);
  if (!selected && hasText(discussionSourceId)) {
    return { clientId: previous, draftDiscussion: { threadId: discussionSourceId }, images, permissions: "read-only", text };
  }
  const message: Parameters<AppBridge["send"]>[0] = {
    ...modelOptions(settings, Boolean(selected)),
    clientId: previous,
    images,
    permissions: settings.permissionValue,
    text,
    threadId: selected?.id,
  };
  if (!selected && settings.newChatType !== "chat") {
    message.type = settings.newChatType;
  }
  if (!selected && hasText(composerProjectId)) {
    message.projectId = composerProjectId;
  }
  return message;
};
export { composerMessage };
