import { MarkdownContext } from "./markdown-context";
import React from "react";
import { chatLinkUrl } from "#src/shared/chat-link";
import { hasText } from "#src/shared/text";

type LinkProps = Readonly<Pick<React.ComponentProps<"a">,
  "href" | "children" | "title" | "id" | "aria-label" | "aria-describedby">>;

const scrollToFootnote = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    const fragment = event.currentTarget.hash.replace(/^#/u, "");
    document.querySelector(`#${CSS.escape(fragment)}`)?.scrollIntoView({ block: "nearest" });
  };

const footnoteDescription = (description: string | undefined, prefix: string): string | undefined => {
  if (hasText(description)) {
    return `${prefix}label`;
  }
  return description;
};

const MarkdownLink = ({ href, children, title, id, "aria-label": ariaLabel, "aria-describedby": description }: LinkProps): React.ReactNode => {
  const context = React.useContext(MarkdownContext);
  const url = chatLinkUrl(href);
  const open = React.useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (context !== false) {
      context.openLink(url);
    }
  }, [context, url]);
  if (context === false) {
    return children;
  }
  if (href?.startsWith(`#${context.footnotePrefix}`) === true) {
    return <a href={href} id={id} aria-label={ariaLabel} aria-describedby={footnoteDescription(description, context.footnotePrefix)} onClick={scrollToFootnote}>{children}</a>;
  }
  if (url !== "") {
    return <a href={url} title={title} onClick={open}>{children}</a>;
  }
  return children;
};

export { MarkdownLink };
