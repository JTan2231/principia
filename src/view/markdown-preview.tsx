import type { Components } from "react-markdown";
import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const plugins = [remarkGfm];
const elements = ["code", "del", "em", "strong", "img", "br"];
const components: Components = {
  br: () => " ",
  img: ({ alt }: { readonly alt?: string; }) => alt,
};

const MarkdownPreviewContent = ({ text }: { readonly text: string; }): React.ReactNode =>
  <ReactMarkdown remarkPlugins={plugins} allowedElements={elements}
    components={components} unwrapDisallowed>{text}</ReactMarkdown>;

const MarkdownPreview = React.memo(MarkdownPreviewContent);

export { MarkdownPreview };
