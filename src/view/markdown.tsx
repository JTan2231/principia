import type { Components } from "react-markdown";
import { MarkdownContext } from "./markdown-context";
import { MarkdownHeading } from "./markdown-heading";
import { MarkdownLink } from "./markdown-link";
import React from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

const gfm = [remarkGfm];
const gfmWithBreaks = [remarkGfm, remarkBreaks];
type ContentProps = Readonly<Pick<React.ComponentProps<"pre">, "children">>;
const markdownComponents: Components = {
  "a": MarkdownLink,
  h2: MarkdownHeading,
  img: ({ alt }: { readonly alt?: string; }) => {
    if (alt === "") {
      return "Image";
    }
    return alt ?? "Image";
  },
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll overflowing code when the block has focus.
  pre: ({ children }: ContentProps) => <pre tabIndex={0}>{children}</pre>,
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll overflowing tables when the wrapper has focus.
  table: ({ children }: ContentProps) => <div className="markdown-table" tabIndex={0}><table>{children}</table></div>,
};

const variantClasses = {
  message: "markdown message-text",
  plain: "markdown",
  user: "markdown message-text user-bubble",
} as const;

const MarkdownContent = ({ text, variant = "plain", lineBreaks = false, openLink }: {
  readonly text: string;
  readonly variant?: keyof typeof variantClasses;
  readonly lineBreaks?: boolean;
  readonly openLink: (url: string) => void;
}): React.ReactNode => {
  const footnotePrefix = `note-${React.useId()}-`;
  const context = React.useMemo(() => ({ footnotePrefix, openLink }), [footnotePrefix, openLink]);
  const rehypeOptions = React.useMemo(() => ({ clobberPrefix: footnotePrefix }), [footnotePrefix]);
  let plugins: typeof gfmWithBreaks = gfm;
  if (lineBreaks) {
    plugins = gfmWithBreaks;
  }
  return <div className={variantClasses[variant]}>
    <MarkdownContext value={context}>
      <ReactMarkdown components={markdownComponents} remarkPlugins={plugins}
        remarkRehypeOptions={rehypeOptions}>{text}</ReactMarkdown>
    </MarkdownContext>
  </div>;
};

const Markdown = React.memo(MarkdownContent);

export { Markdown };
