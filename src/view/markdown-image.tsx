import { ImagePreview } from "./image-preview";
import { MarkdownContext } from "./markdown-context";
import React from "react";
import { hasText } from "#src/shared/text";

const imagePath = (src: string): string => {
  try { return decodeURIComponent(src); }
  catch { return ""; }
};
const MarkdownImage = ({ src, alt }: { readonly src?: string | Readonly<Pick<Blob, "size">>; readonly alt?: string }): React.ReactNode => {
  const context = React.useContext(MarkdownContext);
  let name = "Image";
  if (hasText(alt)) { name = alt; }
  if (context === false || !hasText(context.threadId) || typeof src !== "string" || !src || src.startsWith("//") ||
      /^[a-z][\w+.-]*:/iu.test(src)) { return name; }
  const path = imagePath(src);
  if (!path) { return name; }
  return <ImagePreview key={`${context.threadId}/${path}`} name={name} path={path} threadId={context.threadId} />;
};

export { MarkdownImage };
