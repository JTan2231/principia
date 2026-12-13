import type { ChatImage } from "#src/shared/rpc";
import { DraftImage } from "./draft-image";
import React from "react";
import { labels } from "./labels";

const DraftImages = ({ images, remove, busy }: {
  readonly images?: readonly ChatImage[]; readonly remove: (index: number) => void; readonly busy: boolean;
}): React.ReactNode => {
  if (!images || images.length === 0) { return false; }
  return <>
    <div className="composer-attachments" aria-label="Attached files">
      {images.map((image, index) => <DraftImage key={`${image.id}-${String(index)}`} image={image} index={index} busy={busy} remove={remove} />)}
    </div>
    {images.some(image => Boolean(image.video) && image.video?.file !== true) && <span className="composer-image-status">{labels.legacyVideoNotice}</span>}
  </>;
};

export { DraftImages };
