import { MarkdownContext } from "./markdown-context";
import React from "react";

type HeadingProps = Readonly<Pick<React.ComponentProps<"h2">, "children" | "id">>;

const MarkdownHeading = ({ children, id }: HeadingProps): React.ReactNode => {
  const context = React.useContext(MarkdownContext);
  if (id === "footnote-label" && context !== false) {
    return <h2 id={`${context.footnotePrefix}label`}>{children}</h2>;
  }
  return <h2 id={id}>{children}</h2>;
};

export { MarkdownHeading };
