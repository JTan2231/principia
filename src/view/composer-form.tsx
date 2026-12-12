import { AttachmentPicker } from "./attachment-picker";
import type { ChatWorkspace } from "./use-chat-workspace";
import { ComposerSendButton } from "./composer-send-button";
import { DraftImages } from "./draft-images";
import React from "react";
import { hasDraftContent } from "./message-draft";
import { labels } from "./labels";
import { useComposerImages } from "./use-composer-images";
import { useComposerInput } from "./use-composer-input";
import { useImageEvents } from "./use-image-events";

const composerPlaceholders = {
  ashtray: "Describe the changes you want to draft",
  "ashtray-observation": "Describe what you want to observe",
  chat: "Message Codex",
} as const;

const placeholderFor = (
  { connection, conversation, discussionSourceId }: Pick<ChatWorkspace, "connection" | "conversation" | "discussionSourceId">,
  observationDiscussion: boolean,
): string => {
  if (!connection.online) { return "Codex is offline"; }
  if (observationDiscussion) { return "Ask about the observation"; }
  if ((discussionSourceId ?? "") !== "") { return "Ask about the draft"; }
  return composerPlaceholders[conversation.chatType];
};
const projectRequired = ({ navigation, conversation }: Pick<ChatWorkspace, "navigation" | "conversation">): boolean =>
  conversation.isNewChat && conversation.isAshtray && (navigation.composerProjectId ?? "") === "";

const ComposerForm = ({ workspace, observationDiscussion = false }: {
  readonly workspace: ChatWorkspace;
  readonly observationDiscussion?: boolean;
}): React.ReactNode => {
  const { conversation: { canCompose, isAshtray, generating, sendingDraft }, viewport } = workspace;
  const inputId = React.useId();
  const needsProject = projectRequired(workspace);
  const { draft, attach, remove, supportsImages } = useComposerImages(workspace);
  const incompatible = Boolean(draft.images?.length) && !supportsImages;
  const canSend = !needsProject && hasDraftContent(draft) && draft.staging !== true && !incompatible;
  const { change, keyDown, submit } = useComposerInput(workspace, draft, canSend);
  const inputDisabled = !canCompose || sendingDraft || (isAshtray && generating);
  const imageEvents = useImageEvents(attach, inputDisabled);
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The form accepts dropped files and the attach button provides keyboard access.
  return <form className="composer" onSubmit={submit} onPaste={imageEvents.handlePaste} onDrop={imageEvents.handleDrop} onDragOver={imageEvents.handleDragOver}>
    {needsProject && <output className="composer-project-prompt">{labels.composerProjectPrompt}</output>}
    <DraftImages images={draft.images} remove={remove} busy={draft.staging === true || inputDisabled} />
    {draft.staging === true && <output className="composer-image-status">{labels.preparingImages}</output>}
    {incompatible && <p className="composer-image-status" role="alert">{labels.selectImageModel}</p>}
    {Boolean(draft.imageError) && !incompatible && <p className="composer-image-status" role="alert">{draft.imageError}</p>}
    <AttachmentPicker attach={attach} supportsImages={supportsImages} disabled={inputDisabled || draft.staging === true || !supportsImages} />
    <label className="visually-hidden" htmlFor={inputId}>{labels.messageCodex}</label>
    <textarea id={inputId} ref={viewport.composer} rows={1} value={draft.text} onKeyDown={keyDown} onChange={change}
      placeholder={placeholderFor(workspace, observationDiscussion)} disabled={inputDisabled} maxLength={65_536} />
    <ComposerSendButton workspace={workspace} canSend={canSend} />
  </form>;
};
export { ComposerForm };
