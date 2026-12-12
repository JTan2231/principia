import Electrobun, { Utils } from "electrobun/main";
import { maxIdentifierLength, text } from "./rpc-validation";
import type { DeepReadonly } from "#src/shared/readonly";
import type { EditorCommand } from "#framebook/shared/editor-host";
import { FramebookFiles } from "./framebook-files";
import type { FramebookRequests } from "#src/shared/framebook";
import type { RequestHandlers } from "./rpc-host";
import { editorCommands } from "#framebook/shared/editor-host";
import { installMenu } from "./framebook-menu";

interface Editor {
  readonly files: FramebookFiles;
  busy: boolean;
  enabled: readonly EditorCommand[];
}

const editors = new Map<string, Editor>();
let focused = "";
const hasFramebookEditors = (): boolean => editors.size > 0;

const editor = (id: string): Editor => {
  const entry = editors.get(id);
  if (!entry) { throw new Error("This Framebook tab is closed."); }
  return entry;
};

type MenuEvent = ReturnType<typeof Electrobun.events.events.app.applicationMenuClicked>;
const installFramebookMenu = (send: (id: string, command: EditorCommand) => void): void => {
  installMenu();
  Electrobun.events.on("application-menu-clicked", ({ data }: DeepReadonly<MenuEvent>) => {
    const entry = editors.get(focused);
    if (!entry || data.data !== focused) { return; }
    const command = entry.enabled.find((action) => action === data.action);
    if (command) { send(focused, command); }
  });
};

const blur = (id: string): void => {
  if (focused === id) {
    focused = "";
    installMenu();
  }
};

const withFiles = async <Result>(id: string, operation: (files: Readonly<FramebookFiles>) => Promise<Result>): Promise<Result> => {
  const entry = editor(id);
  if (entry.busy) { throw new Error("Wait for the current Framebook operation to finish."); }
  entry.busy = true;
  try {
    return await operation(entry.files);
  } finally {
    entry.busy = false;
  }
};

const framebookActions: RequestHandlers<keyof FramebookRequests> = {
  framebookAdd: async ({ id }) => withFiles(id, async () => FramebookFiles.add()),
  framebookExport: async ({ frame, id }) => withFiles(id, async (files) => files.exportPNG(frame)),
  framebookFocus: ({ active, id }) => {
    const entry = editor(id);
    if (typeof active !== "boolean") { throw new TypeError("Select a Framebook tab."); }
    if (!active) { blur(id); return; }
    if (focused !== id) {
      focused = id;
      installMenu(id, entry.enabled);
    }
  },
  framebookMenu: ({ enabled, id }) => {
    const entry = editor(id);
    if (!Array.isArray(enabled) || !enabled.every((action: EditorCommand) => editorCommands.includes(action))) {
      throw new TypeError("Select valid Framebook commands.");
    }
    entry.enabled = enabled;
    if (focused === id) { installMenu(id, enabled); }
  },
  framebookOpen: async ({ id }) => withFiles(id, async (files) => files.open()),
  framebookRead: ({ id }) => {
    if (focused !== id || !editors.has(id)) { return ""; }
    return Utils.clipboardReadText() ?? "";
  },
  framebookRelease: ({ id }) => {
    if (editor(id).busy) { throw new Error("Wait for Framebook to finish before closing this tab."); }
    blur(id);
    editors.delete(id);
  },
  framebookReveal: async ({ id, path }) => withFiles(id, async (files) => files.reveal(path)),
  framebookSave: async ({ frames, id, path }) => withFiles(id, async (files) => files.save(frames, path)),
  framebookStart: ({ id }) => {
    text(id, "Framebook tab ID", maxIdentifierLength);
    if (editors.has(id)) { throw new Error("This Framebook tab is already open."); }
    editors.set(id, { busy: false, enabled: [], files: new FramebookFiles() });
  },
  framebookWrite: ({ id, text: content }) => {
    if (focused !== id || !editors.has(id)) { throw new Error("Select the Framebook tab to copy text."); }
    if (typeof content !== "string" || content.includes("\0")) { throw new TypeError("Select valid text to copy."); }
    Utils.clipboardWriteText(content);
  },
};

export { framebookActions, hasFramebookEditors, installFramebookMenu };
