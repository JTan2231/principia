import React from "react";

interface MarkdownNavigation {
  readonly threadId?: string;
  readonly footnotePrefix: string;
  readonly openLink: (url: string) => void;
}

const MarkdownContext = React.createContext<MarkdownNavigation | false>(false);

export { MarkdownContext };
