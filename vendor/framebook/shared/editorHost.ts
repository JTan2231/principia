import type { Frame } from "../core/model";

export const editorCommands = [
  "add",
  "open",
  "save",
  "saveAs",
  "reveal",
  "exportPNG",
  "undo",
  "redo",
  "earlier",
  "later",
  "duplicate",
  "reset",
  "delete",
] as const;
export type EditorCommand = (typeof editorCommands)[number];

export interface OpenDocument {
  frames: Frame[];
  path: string | null;
}
export interface SaveResult {
  path: string;
  prompt: string;
}

export interface EditorHost {
  open(): Promise<OpenDocument | null>;
  add(): Promise<Frame | null>;
  save(frames: Frame[], path: string | null): Promise<SaveResult | null>;
  exportPNG(frame: Frame): Promise<string | null>;
  reveal(path: string): Promise<void>;
  readClipboard(): Promise<string>;
  writeClipboard(text: string): Promise<void>;
  updateMenu(enabled: EditorCommand[]): Promise<void>;
  onCommand(handler: (command: EditorCommand) => void): () => void;
  onClose(handler: () => Promise<boolean>): () => void;
}
