import type { ChatWorkspace } from "./use-chat-workspace";
import type { ImageFile } from "./stage-images";
import type { MessageDraft } from "./message-draft";
import React from "react";
import { emptyDraft } from "./message-draft";
import { hasText } from "#src/shared/text";
import { messageFor } from "./feed";
import { stageImages } from "./stage-images";

interface ComposerImages {
  readonly attach: (files: readonly ImageFile[]) => void;
  readonly remove: (index: number) => void;
  readonly draft: MessageDraft;
  readonly supportsImages: boolean;
}

const useComposerImages = ({ bridge, delivery: { drafts, setDraft }, discussionSourceId, navigation: { draftKey, isOpenComposer, selectedId }, settings }: ChatWorkspace): ComposerImages => {
  const draft = drafts[draftKey] ?? emptyDraft;
  const supportsImages = (hasText(discussionSourceId) && !hasText(selectedId)) ||
    settings.selectedModel?.inputModalities.includes("image") !== false;
  const updateDraft = React.useCallback((update: (previous: MessageDraft) => MessageDraft) => {
    if (hasText(selectedId) || isOpenComposer(draftKey)) { setDraft(draftKey, update); }
  }, [draftKey, isOpenComposer, selectedId, setDraft]);
  const reportError = React.useCallback((imageError: string) => {
    updateDraft(previous => ({ ...previous, imageError, staging: false }));
  }, [updateDraft]);
  const stage = React.useCallback(async (files: readonly ImageFile[]) => {
    if (files.length === 0 || draft.staging === true) { return; }
    if (!supportsImages) {
      reportError("Select a model that supports image input.");
      return;
    }
    updateDraft(previous => ({ ...previous, imageError: "", staging: true }));
    try {
      const images = await stageImages(bridge, draft, files);
      updateDraft(previous => ({ ...previous, images: [...previous.images ?? [], ...images], staging: false }));
    } catch (error) {
      reportError(messageFor(error));
    }
  }, [bridge, draft, reportError, supportsImages, updateDraft]);
  const attach = React.useCallback((files: readonly ImageFile[]) => { void stage(files); }, [stage]);
  const remove = React.useCallback((index: number) => {
    updateDraft(previous => ({ ...previous, imageError: "", images: previous.images?.filter((_image, position) => position !== index) }));
  }, [updateDraft]);
  return { attach, draft, remove, supportsImages };
};

export { useComposerImages };
