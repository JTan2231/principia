import type { AppBridge } from "#src/shared/rpc";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { MessageDraft } from "./message-draft";
import { conversationOptions } from "./message-options";
import { hasText } from "#src/shared/text";

const modelOptions = (
  { modelValue, modelOverride, effortValue, pendingEffort, selectedModel }: ChatWorkspace["settings"],
  selected: boolean
): ReturnType<typeof conversationOptions> => {
  let model: string | undefined = modelValue;
  if (selected) {
    model = modelOverride;
  }
  let effort = pendingEffort;
  if (!selected || selectedModel) {
    effort = effortValue;
  }
  return conversationOptions(model, effort);
};

const composerMessage = (
  { discussionSourceId, navigation, settings }: Pick<ChatWorkspace, "discussionSourceId" | "navigation" | "settings">,
  { text, images }: MessageDraft
): Parameters<AppBridge["send"]>[0] => {
  const { selected, composerProjectId } = navigation;
  if (!selected && hasText(discussionSourceId)) {
    return { draftDiscussion: { threadId: discussionSourceId }, images, permissions: "read-only", text };
  }
  const message: Parameters<AppBridge["send"]>[0] = {
    ...modelOptions(settings, Boolean(selected)),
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
