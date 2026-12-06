import { Icon } from "./icon";
import type { ImageFile } from "./stage-images";
import React from "react";
import { imageTypes } from "#src/shared/image-limits";

const acceptedTypes = imageTypes.join(",");
const AttachmentPicker = ({ attach, disabled, supportsImages }: {
  readonly attach: (files: readonly ImageFile[]) => void; readonly disabled: boolean; readonly supportsImages: boolean;
}): React.ReactNode => {
  const input = React.useRef<HTMLInputElement>(null);
  const pick = React.useCallback(() => { input.current?.click(); }, []);
  const select = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    attach([...event.currentTarget.files ?? []]);
    event.currentTarget.value = "";
  }, [attach]);
  let title = "Attach images";
  if (!supportsImages) { title = "Select a model that supports image input."; }
  return <>
    <input ref={input} type="file" hidden aria-label="Image files" accept={acceptedTypes} multiple disabled={disabled} onChange={select} />
    <button type="button" className="icon-button attach-button" aria-label="Attach images" title={title} onClick={pick} disabled={disabled}>
      <Icon name="plus" size={20} />
    </button>
  </>;
};

export { AttachmentPicker };
