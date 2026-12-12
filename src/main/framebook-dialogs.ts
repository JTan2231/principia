import { Utils } from "electrobun/main";
import { exists } from "#framebook/io/files";
import nodePath from "node:path";

const source = async (allowedFileTypes: string): Promise<string> => {
  const [path = ""] = await Utils.openFileDialog({
    allowedFileTypes, allowsMultipleSelection: false, canChooseDirectory: true, canChooseFiles: true,
  });
  if (!path) { return ""; }
  return nodePath.resolve(path);
};

// Electrobun has an open panel. Use the macOS save panel for a new file or workspace directory.
const saveDialog = `on run argv
  try
    set picked to choose file name with prompt (item 1 of argv) default name (item 2 of argv)
    return POSIX path of picked
  on error number -128
    return ""
  end try
end run`;
const replaceButton = 1;

const savePanel = async (title: string, name: string): Promise<string> => {
  const picker = Bun.spawn(["/usr/bin/osascript", "-e", saveDialog, "--", title, name], { stderr: "pipe", stdout: "pipe" });
  const [output, error, code] = await Promise.all([
    new Response(picker.stdout).text(), new Response(picker.stderr).text(), picker.exited,
  ]);
  if (code !== 0) {
    throw new Error(error.trim() || "Could not open the save panel.");
  }
  return output.replace(/\r?\n$/u, "");
};

const confirmReplace = async (title: string, target: string): Promise<boolean> => {
  const { response } = await Utils.showMessageBox({
    buttons: ["Cancel", "Replace"], cancelId: 0, defaultId: 0,
    message: `Replace ${nodePath.basename(target)}?`, title, type: "question",
  });
  return response === replaceButton;
};

const destination = async (title: string, name: string, suffix: ".png" | ".framebook"): Promise<string> => {
  const selected = await savePanel(title, name);
  if (!selected) { return ""; }
  const path = nodePath.resolve(selected);
  if (nodePath.extname(path).toLowerCase() === suffix) { return path; }
  // Adding the extension can change the file that the save panel checked for replacement.
  const target = path + suffix;
  if (await exists(target) && !(await confirmReplace(title, target))) { return ""; }
  return target;
};

export { destination, source };
