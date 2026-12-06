import type { ChatImage } from "#src/shared/rpc";
import { ImagePreview } from "./image-preview";
import type React from "react";

const MessageImages = ({ images }: { readonly images?: readonly ChatImage[] }): React.ReactNode => {
  if (!images || images.length === 0) { return false; }
  return <div className="message-images">{images.map((image, index) =>
    <ImagePreview key={`${image.id}-${String(index)}`} id={image.id} name={image.name} />)}</div>;
};

export { MessageImages };
