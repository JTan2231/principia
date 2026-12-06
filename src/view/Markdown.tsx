import { createContext, memo, useContext, useId, useMemo } from "react";
import type { ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { chatLinkUrl } from "../shared/chat-link";

const gfm = [remarkGfm];
const gfmWithBreaks = [remarkGfm, remarkBreaks];
const previewElements = ["code", "del", "em", "strong", "img", "br"];
const previewComponents: Components = {
  img: ({ alt }) => alt,
  br: () => " ",
};

function MarkdownPreviewContent({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={gfm} allowedElements={previewElements}
    components={previewComponents} unwrapDisallowed>{text}</ReactMarkdown>;
}

const MarkdownContext = createContext<{
  footnotePrefix: string;
  openLink: (url: string) => void;
} | null>(null);

function MarkdownLink({ href, children, title, id, "aria-label": ariaLabel, "aria-describedby": ariaDescription }: ComponentProps<"a">) {
  const context = useContext(MarkdownContext);
  if (context === null) return children;
  if (href?.startsWith(`#${context.footnotePrefix}`) === true) {
    return <a href={href} id={id} aria-label={ariaLabel}
      aria-describedby={ariaDescription ? `${context.footnotePrefix}label` : undefined}
      onClick={event => {
        event.preventDefault();
        globalThis.document.querySelector(`#${globalThis.CSS.escape(href.slice(1))}`)?.scrollIntoView({ block: "nearest" });
      }}>{children}</a>;
  }
  const url = chatLinkUrl(href);
  return url ? <a href={url} title={title} onClick={event => {
      event.preventDefault();
      context.openLink(url);
  }}>{children}</a> : children;
}

function MarkdownHeading({ children, id }: ComponentProps<"h2">) {
  const context = useContext(MarkdownContext);
  const headingId = id === "footnote-label" && context ? `${context.footnotePrefix}label` : id;
  return <h2 id={headingId}>{children}</h2>;
}

const markdownComponents: Components = {
  "a": MarkdownLink,
  h2: MarkdownHeading,
  img: ({ alt }) => alt === "" ? "Image" : alt ?? "Image",
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll overflowing code.
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll overflowing tables.
  table: ({ children }) => <div className="markdown-table" tabIndex={0}><table>{children}</table></div>,
};

function MarkdownContent({ text, className = "", lineBreaks = false, openLink }: {
  text: string;
  className?: string;
  lineBreaks?: boolean;
  openLink: (url: string) => void;
}) {
  const footnotePrefix = `note-${useId()}-`;
  const context = useMemo(() => ({ footnotePrefix, openLink }), [footnotePrefix, openLink]);
  const rehypeOptions = useMemo(() => ({ clobberPrefix: footnotePrefix }), [footnotePrefix]);
  return <div className={className ? `markdown ${className}` : "markdown"}>
    <MarkdownContext value={context}>
      <ReactMarkdown components={markdownComponents} remarkPlugins={lineBreaks ? gfmWithBreaks : gfm}
        remarkRehypeOptions={rehypeOptions}>{text}</ReactMarkdown>
    </MarkdownContext>
  </div>;
}

export const MarkdownPreview = memo(MarkdownPreviewContent);
export const Markdown = memo(MarkdownContent);
