import { ClipboardBridge } from "./clipboard-bridge";
import { CopyButton } from "./copy-button";
import type { DeepReadonly } from "#src/shared/readonly";
import type { ExtraProps } from "react-markdown";
import React from "react";
import { labels } from "./labels";

type MarkdownNode = DeepReadonly<ExtraProps["node"]>;

const codeBlockText = (node: MarkdownNode): string => {
  const code = node?.children.at(0);
  if (code?.type !== "element" || code.tagName !== "code") { return ""; }
  const text = code.children.at(0);
  if (text?.type !== "text") { return ""; }
  // The Markdown renderer appends one newline to nonempty code values.
  return text.value.replace(/\n$/u, "");
};

const MarkdownCodeBlock = ({ children, node }: {
  readonly children?: React.ReactNode;
  readonly node?: MarkdownNode;
}): React.ReactNode => {
  const copyMessageText = React.useContext(ClipboardBridge);

  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll overflowing code when the wrapper has focus.
  const scrollArea = <div className="markdown-code-scroll" tabIndex={0}><pre>{children}</pre></div>;
  return <div className="markdown-code-block">
    {copyMessageText !== false && <div className="markdown-code-actions">
      <CopyButton text={codeBlockText(node)} label={labels.copyCode} copyMessageText={copyMessageText} />
    </div>}
    {scrollArea}
  </div>;
};

export { MarkdownCodeBlock };
