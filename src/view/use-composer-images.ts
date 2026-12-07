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

const useComposerImages = ({ bridge, delivery: { drafts, setDraft }, discussionSourceId, navigation: { draftKey, selectedId }, settings }: ChatWorkspace): ComposerImages => {
  const draft = drafts[draftKey] ?? emptyDraft;
  const supportsImages = (hasText(discussionSourceId) && !hasText(selectedId)) ||
    settings.selectedModel?.inputModalities.includes("image") !== false;
  const reportError = React.useCallback((imageError: string) => {
    setDraft(draftKey, previous => ({ ...previous, imageError, staging: false }));
  }, [draftKey, setDraft]);
  const stage = React.useCallback(async (files: readonly ImageFile[]) => {
    if (files.length === 0 || draft.staging === true) { return; }
    if (!supportsImages) {
      reportError("Select a model that supports image input.");
      return;
    }
    setDraft(draftKey, previous => ({ ...previous, imageError: "", staging: true }));
    try {
      const images = await stageImages(bridge, draft, files);
      setDraft(draftKey, previous => ({ ...previous, images: [...previous.images ?? [], ...images], staging: false }));
    } catch (error) {
      reportError(messageFor(error));
    }
  }, [bridge, draft, draftKey, reportError, setDraft, supportsImages]);
  const attach = React.useCallback((files: readonly ImageFile[]) => { void stage(files); }, [stage]);
  const remove = React.useCallback((index: number) => {
    setDraft(draftKey, previous => ({ ...previous, imageError: "", images: previous.images?.filter((_image, position) => position !== index) }));
  }, [draftKey, setDraft]);
  return { attach, draft, remove, supportsImages };
};

export { useComposerImages };
