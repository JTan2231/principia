import type { ChatImage } from "#src/shared/rpc";
import { ImagePreview } from "./image-preview";
import type React from "react";
import { VideoPreview } from "./video-preview";

const AttachmentPreview = ({ image }: { readonly image: ChatImage }): React.ReactNode => {
  if (image.video) { return <VideoPreview image={image} video={image.video} />; }
  return <ImagePreview id={image.id} name={image.name} />;
};

export { AttachmentPreview };
