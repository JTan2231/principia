import type { ChatImage } from "#src/shared/rpc";
import { Icon } from "./icon";
import { ImagePreview } from "./image-preview";
import React from "react";

const DraftImage = ({ image, remove, index, busy }: {
  readonly image: ChatImage; readonly remove: (index: number) => void; readonly index: number; readonly busy: boolean;
}): React.ReactNode => {
  const discard = React.useCallback(() => { remove(index); }, [index, remove]);
  return <span className="draft-image"><ImagePreview id={image.id} name={image.name} />
    <button className="icon-button" type="button" aria-label={`Remove ${image.name}`} disabled={busy} onClick={discard}>
      <Icon name="close" size={16} />
    </button>
  </span>;
};

export { DraftImage };
