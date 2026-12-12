import { createRoot, type Root } from "react-dom/client";
import type { EditorHost } from "../shared/editorHost";
import { App } from "./App";

export function mountEditor(element: HTMLElement, host: EditorHost): Root {
  const root = createRoot(element);
  root.render(<App host={host} />);
  return root;
}
