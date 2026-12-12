import { App } from "./App";
import type { EditorHost } from "#framebook/shared/editor-host";
import React from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";

// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- React owns the DOM container after mounting.
const mountEditor = (element: HTMLElement, host: Readonly<EditorHost>): Root => {
  const root = createRoot(element);
  root.render(React.createElement(App, { host }));
  return root;
};

export { mountEditor };
