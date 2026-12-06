import { memo, useId } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { chatLinkUrl } from "../shared/chat-link";

const gfm = [remarkGfm];
const gfmWithBreaks = [remarkGfm, remarkBreaks];
const previewElements = ["code", "del", "em", "strong", "img", "br"];
const previewComponents: Components = {
  img: ({ alt }) => <>{alt}</>,
  br: () => <> </>,
};

export const MarkdownPreview = memo(function MarkdownPreview({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={gfm} allowedElements={previewElements}
    components={previewComponents} unwrapDisallowed>{text}</ReactMarkdown>;
});

export const Markdown = memo(function Markdown({ text, className = "", lineBreaks, openLink }: {
  text: string;
  className?: string;
  lineBreaks?: boolean;
  openLink: (url: string) => void;
}) {
  const footnotePrefix = `note-${useId()}-`;
  const footnoteLabelId = `${footnotePrefix}label`;
  const components: Components = {
    a: ({ href, children, title, ...props }) => {
      if (href?.startsWith(`#${footnotePrefix}`)) {
        return <a href={href} id={props.id} aria-label={props["aria-label"]}
          aria-describedby={props["aria-describedby"] ? footnoteLabelId : undefined}
          onClick={event => {
            event.preventDefault();
            document.getElementById(href.slice(1))?.scrollIntoView({ block: "nearest" });
          }}>{children}</a>;
      }
      const url = chatLinkUrl(href);
      return url ? <a href={url} title={title} onClick={event => {
        event.preventDefault();
        openLink(url);
      }}>{children}</a> : <>{children}</>;
    },
    h2: ({ children, id }) => <h2 id={id === "footnote-label" ? footnoteLabelId : id}>{children}</h2>,
    img: ({ alt }) => <>{alt || "Image"}</>,
    pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
    table: ({ children }) => <div className="markdown-table" tabIndex={0}><table>{children}</table></div>,
  };
  return <div className={className ? `markdown ${className}` : "markdown"}>
    <ReactMarkdown components={components} remarkPlugins={lineBreaks ? gfmWithBreaks : gfm}
      remarkRehypeOptions={{ clobberPrefix: footnotePrefix }}>{text}</ReactMarkdown>
  </div>;
});
