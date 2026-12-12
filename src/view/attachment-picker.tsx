import { imageTypes, videoTypes } from "#src/shared/image-limits";
import type { AttachmentFile } from "./attachment-file";
import { Icon } from "./icon";
import React from "react";

const acceptedTypes = [...imageTypes, ...videoTypes, ".mp4", ".mov", ".m4v", ".webm"].join(",");
const AttachmentPicker = ({ attach, disabled, supportsImages }: {
  readonly attach: (files: readonly AttachmentFile[]) => void; readonly disabled: boolean; readonly supportsImages: boolean;
}): React.ReactNode => {
  const input = React.useRef<HTMLInputElement>(null);
  const pick = React.useCallback(() => { input.current?.click(); }, []);
  const select = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    attach([...event.currentTarget.files ?? []]);
    event.currentTarget.value = "";
  }, [attach]);
  let title = "Attach files";
  if (!supportsImages) { title = "Select a model that supports image input."; }
  return <>
    <input ref={input} type="file" hidden aria-label="Image and video files" accept={acceptedTypes} multiple disabled={disabled} onChange={select} />
    <button type="button" className="icon-button attach-button" aria-label="Attach files" title={title} onClick={pick} disabled={disabled}>
      <Icon name="plus" size={20} />
    </button>
  </>;
};

export { AttachmentPicker };
