import type { ChatImage } from "#src/shared/rpc";
import { DraftImage } from "./draft-image";
import React from "react";

const DraftImages = ({ images, remove, busy }: {
  readonly images?: readonly ChatImage[]; readonly remove: (index: number) => void; readonly busy: boolean;
}): React.ReactNode => {
  if (!images || images.length === 0) { return false; }
  return <div className="composer-attachments" aria-label="Attached images">
    {images.map((image, index) => <DraftImage key={`${image.id}-${String(index)}`} image={image} index={index} busy={busy} remove={remove} />)}
  </div>;
};

export { DraftImages };
