import { ApplicationMenu } from "electrobun/main";
import type { ApplicationMenuItemConfig } from "electrobun/main";
import type { EditorCommand } from "#framebook/shared/editor-host";

const installMenu = (id = "", enabled: readonly EditorCommand[] = []): void => {
  const item = (action: EditorCommand, label: string, accelerator?: string): ApplicationMenuItemConfig => ({
    accelerator, action, data: id, enabled: enabled.includes(action), label,
  });
  const menu: ApplicationMenuItemConfig[] = [{ label: "Principia", submenu: [{ accelerator: "q", role: "quit" }] }];
  const history = (action: "undo" | "redo", label: string, accelerator: string): ApplicationMenuItemConfig => {
    if (id) { return item(action, label, accelerator); }
    return { role: action };
  };
  if (id) {
    menu.push({
      label: "File",
      submenu: [
        item("add", "Add Frame…", "n"),
        item("open", "Open Workspace…", "o"),
        { type: "separator" },
        item("save", "Save Workspace…", "s"),
        item("saveAs", "Save Workspace As…", "Command+Shift+s"),
        item("reveal", "Reveal Exports"),
        item("exportPNG", "Export Selected Frame PNG…", "Command+Shift+e"),
      ],
    });
  }
  menu.push({
    label: "Edit",
    submenu: [
      history("undo", "Undo", "z"),
      history("redo", "Redo", "Command+Shift+z"),
      { type: "separator" },
      { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" },
    ],
  });
  if (id) {
    menu.push({
      label: "Frame",
      submenu: [
        item("earlier", "Earlier"),
        item("later", "Later"),
        item("duplicate", "Duplicate Frame", "d"),
        item("reset", "Reset Frame Edits"),
        item("delete", "Delete Frame"),
      ],
    });
  }
  menu.push({ label: "Window", submenu: [{ accelerator: "w", role: "close" }] });
  ApplicationMenu.setApplicationMenu(menu);
};

export { installMenu };
