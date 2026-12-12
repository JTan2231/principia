import type { CaptureNode, Frame } from "#framebook/core/model";
import type { EditorCommand, EditorHost } from "#framebook/shared/editor-host";
import { absent, hasEdits } from "./workspace";
import { editable, resetFrame } from "#framebook/core/edit";
import type { Clipboard } from "./clipboard";
import type { Editor } from "./workspace";
import type { Files } from "./files";
import type { MenuItem } from "./menu-button";
import React from "react";
import { editsText } from "./clipboard";
import { flushSync } from "react-dom";

interface Menus {
  readonly fileActions: () => MenuItem[];
  readonly editActions: () => MenuItem[];
  readonly frameActions: (frame?: Frame) => MenuItem[];
  readonly nodeActions: (frame: Frame, node?: CaptureNode) => MenuItem[];
}

const modifierKey = (): string => {
  if (navigator.platform.toLowerCase().includes("mac")) { return "⌘"; }
  return "Ctrl+";
};
const modifier = modifierKey();
const step = 1;

const nodeActions = (editor: Editor, clipboard: Clipboard): Menus["nodeActions"] =>
  (frame, node): MenuItem[] => {
    const frozen = editor.original && editor.frameID === frame.id;
    const actions: MenuItem[] = [
      {
        action: (): void => { if (node) { clipboard.copy(frame, node); } },
        disabled: frozen || !node || !editable(frame, node),
        label: "Copy item",
        shortcut: `${modifier}C`,
      },
      {
        action: (): void => { clipboard.paste(frame); },
        disabled: frozen || !clipboard.canReadItem,
        label: "Paste item",
        shortcut: `${modifier}V`,
      },
    ];
    if (node && Boolean(node.parentID)) {
      actions.push({
        action: (): void => { editor.choose(frame.id, node.parentID); },
        label: "Select containing group",
      });
    }
    return actions;
  };

const frameActions = (editor: Editor): Menus["frameActions"] =>
  (frame): MenuItem[] => {
    const { frames } = editor;
    const index = frames.findIndex(candidate => candidate.id === frame?.id);
    return [
      {
        action: (): void => { if (frame) { editor.move(frame.id, frames[index - step].id, false); } },
        command: "earlier",
        disabled: index <= 0,
        label: "Earlier",
      },
      {
        action: (): void => { if (frame) { editor.move(frame.id, frames[index + step].id, true); } },
        command: "later",
        disabled: index === -step || index >= frames.length - step,
        label: "Later",
      },
      {
        action: (): void => { if (frame) { editor.duplicate(frame); } },
        command: "duplicate",
        disabled: !frame,
        label: "Duplicate frame",
        shortcut: `${modifier}D`,
      },
      {
        action: (): void => { if (frame) { editor.change(frame.id, resetFrame, () => absent); } },
        command: "reset",
        disabled: !frame || (editor.original && frame.id === editor.frameID) || !hasEdits(frame),
        label: "Reset frame edits",
      },
      {
        action: (): void => { if (frame) { editor.remove(frame); } },
        command: "delete",
        disabled: !frame,
        label: "Delete frame",
      },
    ];
  };

const fileActions = (editor: Editor, files: Files): MenuItem[] => [
  { action: files.add, command: "add", label: "Add frame…", shortcut: `${modifier}N` },
  { action: files.open, command: "open", label: "Open workspace…", shortcut: `${modifier}O` },
  { action: files.save, command: "save", label: "Save workspace…", shortcut: `${modifier}S` },
  { action: files.saveAs, command: "saveAs", label: "Save workspace as…", shortcut: `⇧${modifier}S` },
  { action: files.reveal, command: "reveal", disabled: files.path === absent || files.path.length === 0, label: "Reveal exports" },
  {
    action: files.exportPNG,
    command: "exportPNG",
    disabled: !editor.frame,
    label: "Export selected frame PNG…",
    shortcut: `⇧${modifier}E`,
  },
];

const editActions = (editor: Editor, files: Files, nodes: Menus["nodeActions"]): MenuItem[] => {
  const actions: MenuItem[] = [
    {
      action: (): void => { if (!editor.original && !files.locked()) { editor.undo(); } },
      command: "undo",
      disabled: !editor.canUndo,
      label: "Undo",
      shortcut: `${modifier}Z`,
    },
    {
      action: (): void => { if (!editor.original && !files.locked()) { editor.redo(); } },
      command: "redo",
      disabled: !editor.canRedo,
      label: "Redo",
      shortcut: `⇧${modifier}Z`,
    },
  ];
  if (editor.frame) { actions.push(...nodes(editor.frame, editor.item)); }
  return actions;
};

const useTextFocus = (): boolean => {
  const [focused, setFocused] = React.useState(false);
  React.useEffect(() => {
    const update = (): void => { setFocused(editsText(document.activeElement)); };
    const afterBlur = (): void => { queueMicrotask(update); };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", afterBlur);
    return (): void => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", afterBlur);
    };
  }, []);
  return focused;
};

const historyCommand = (command: EditorCommand): boolean => command === "undo" || command === "redo";

const enabledCommands = (actions: readonly MenuItem[], blocked: boolean, focused: boolean): EditorCommand[] => {
  if (blocked) { return []; }
  const enabled: EditorCommand[] = [];
  for (const { command, disabled } of actions) {
    if (command && (disabled !== true || (focused && historyCommand(command)))) {
      enabled.push(command);
    }
  }
  return enabled;
};

interface Session {
  readonly host: Readonly<EditorHost>;
  readonly files: Files;
  readonly actions: readonly MenuItem[];
  readonly closeMenu: () => void;
  readonly failed: Editor["failed"];
}

const useHostMenu = ({ host, files, actions, closeMenu, failed }: Session): void => {
  const focused = useTextFocus();
  const enabled = enabledCommands(actions, files.blocked, focused);
  const enabledKey = enabled.join(",");
  // A blur can commit a field. Resolve the command after React applies that edit.
  const invoke = React.useEffectEvent((command: EditorCommand): void => {
    const action = actions.find(item => item.command === command);
    if (action && action.disabled !== true) {
      closeMenu();
      action.action();
    }
  });
  const onCommand = React.useEffectEvent((command: EditorCommand): void => {
    if (files.blocked || files.locked()) { return; }
    const active = document.activeElement;
    if (historyCommand(command) && editsText(active)) {
      // oxlint-disable-next-line typescript/no-deprecated -- WebKit owns the native text field undo and redo history.
      document.execCommand(command);
      return;
    }
    // oxlint-disable-next-line node/no-sync -- React must finish the input blur before dispatching the host command.
    if (active instanceof HTMLInputElement) { flushSync(() => { active.blur(); }); }
    invoke(command);
  });
  React.useEffect(() => host.onCommand(onCommand), [host]);
  const update = React.useEffectEvent(async (): Promise<void> => {
    try {
      await host.updateMenu(enabled);
    } catch (error) {
      failed(error);
    }
  });
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Publish only when the host or its set of enabled commands changes.
  React.useEffect(() => { void update(); }, [host, enabledKey]);
};

interface MenuOptions {
  readonly host: Readonly<EditorHost>;
  readonly editor: Editor;
  readonly files: Files;
  readonly clipboard: Clipboard;
  readonly closeMenu: () => void;
}

const useMenus = ({ host, editor, files, clipboard, closeMenu }: MenuOptions): Menus => {
  const nodes = nodeActions(editor, clipboard);
  const menus: Menus = {
    editActions: () => editActions(editor, files, nodes),
    fileActions: () => fileActions(editor, files),
    frameActions: frameActions(editor),
    nodeActions: nodes,
  };
  const actions = [...menus.fileActions(), ...menus.editActions(), ...menus.frameActions(editor.frame)];
  useHostMenu({ actions, closeMenu, failed: editor.failed, files, host });
  return menus;
};

export { type Menus, useMenus };
