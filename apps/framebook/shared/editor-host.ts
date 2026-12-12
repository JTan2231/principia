import type { Frame } from "#framebook/core/model";

const editorCommands = [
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
type EditorCommand = (typeof editorCommands)[number];

interface OpenDocument {
  frames: Frame[];
  path: string | null;
}
interface SaveResult {
  path: string;
  prompt: string;
}

interface EditorHost {
  open: () => Promise<OpenDocument | null>;
  add: () => Promise<Frame | null>;
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The host passes the snapshot to the desktop file API.
  save: (frames: Frame[], path: string | null) => Promise<SaveResult | null>;
  exportPNG: (frame: Frame) => Promise<string | null>;
  reveal: (path: string) => Promise<void>;
  readClipboard: () => Promise<string>;
  writeClipboard: (text: string) => Promise<void>;
  // oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- The menu RPC sends a command array.
  updateMenu: (enabled: EditorCommand[]) => Promise<void>;
  onCommand: (handler: (command: EditorCommand) => void) => () => void;
  onClose: (handler: () => Promise<boolean>) => () => void;
}

export {
  editorCommands,
  type EditorCommand,
  type OpenDocument,
  type SaveResult,
  type EditorHost,
};
