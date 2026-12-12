import { releaseVideos, stageImages } from "./stage-images";
import type { AttachmentFile } from "./attachment-file";
import type { ChatWorkspace } from "./use-chat-workspace";
import type { MessageDraft } from "./message-draft";
import React from "react";
import { emptyDraft } from "./message-draft";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { settleRequest } from "./settle-request";

interface ComposerImages {
  readonly attach: (files: readonly AttachmentFile[]) => void;
  readonly remove: (index: number) => void;
  readonly draft: MessageDraft;
  readonly supportsImages: boolean;
}

const useComposerImages = ({ bridge, delivery: { drafts, setDraft }, discussionSourceId, navigation: { composerProjectId, draftKey, isOpenComposer, selectedId }, settings, stagingKeys }: ChatWorkspace): ComposerImages => {
  const draft = drafts[draftKey] ?? emptyDraft;
  const supportsImages = (selectedId ?? discussionSourceId ?? composerProjectId)?.startsWith("@") !== true && ((hasText(discussionSourceId) && !hasText(selectedId)) ||
    settings.selectedModel?.inputModalities.includes("image") !== false);
  const updateDraft = React.useCallback((update: (previous: MessageDraft) => MessageDraft) => {
    if (!stagingKeys.current.has(draftKey) || (!hasText(selectedId) && !isOpenComposer(draftKey))) { return false; }
    setDraft(draftKey, update);
    return true;
  }, [draftKey, isOpenComposer, selectedId, setDraft, stagingKeys]);
  const reportError = React.useCallback((imageError: string) => {
    updateDraft(previous => ({ ...previous, imageError, staging: "" }));
  }, [updateDraft]);
  const progress = React.useCallback((staging: string): void => {
    if (!updateDraft(previous => ({ ...previous, imageError: "", staging }))) { throw new Error("The composer closed."); }
  }, [updateDraft]);
  const attach = React.useCallback((files: readonly AttachmentFile[]) => {
    if (files.length === 0 || stagingKeys.current.has(draftKey)) { return; }
    stagingKeys.current.add(draftKey);
    void settleRequest(async () => {
      if (!supportsImages) { throw new Error("Select a model that supports image input."); }
      const images = await stageImages({ bridge, progress }, draft, files);
      if (!updateDraft(previous => ({ ...previous, images: [...previous.images ?? [], ...images], staging: "" }))) {
        await releaseVideos(bridge, images);
      }
    }, error => { reportError(messageFor(error)); }, () => { stagingKeys.current.delete(draftKey); });
  }, [bridge, draft, draftKey, progress, reportError, stagingKeys, supportsImages, updateDraft]);
  const remove = React.useCallback((index: number) => {
    setDraft(draftKey, previous => ({ ...previous, imageError: "", images: previous.images?.filter((_image, position) => position !== index) }));
  }, [draftKey, setDraft]);
  return { attach, draft, remove, supportsImages };
};

export { useComposerImages };
