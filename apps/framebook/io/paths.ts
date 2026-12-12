import { lstat, realpath } from "node:fs/promises";
import { exists } from "./files";
import { homedir } from "node:os";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";

const homePrefix = "~/";

const absolute = (path: string): string => {
  if (typeof path !== "string" || !path.trim()) { throw new Error("Choose a file or folder."); }
  if (path.startsWith(homePrefix)) {
    return nodePath.resolve(nodePath.join(homedir(), path.slice(homePrefix.length)));
  }
  return nodePath.resolve(path);
};

const suffix = (path: string): string => nodePath.extname(path).toLowerCase();

const requireNative = (path: string): void => {
  if (suffix(path) !== ".framebook") {
    throw new Error("Save the workspace with the .framebook extension.");
  }
};

// Resolve the nearest existing ancestor before creating an output directory.
// This also detects destinations inside packages reached through a symlink.
const resolvedParent = async (path: string): Promise<string> => {
  let current = nodePath.dirname(path);
  const tail: string[] = [];
  // oxlint-disable-next-line eslint/no-await-in-loop -- Walk toward the root until an existing ancestor is found.
  while (!(await exists(current))) {
    tail.unshift(nodePath.basename(current));
    current = nodePath.dirname(current);
  }
  return nodePath.join(await realpath(current), ...tail);
};

const checkOutput = async (path: string, workspacePath?: string): Promise<void> => {
  let parent = await resolvedParent(path);
  const source = isDefined(workspacePath) && absolute(workspacePath);
  for (;;) {
    if ([".framebook", ".swiftuicanvas"].includes(suffix(parent)) || parent === source) {
      throw new Error("Choose an output path outside the workspace or capture package.");
    }
    const next = nodePath.dirname(parent);
    if (next === parent) { return; }
    parent = next;
  }
};

const checkPNGOutput = async (path: string, workspacePath?: string): Promise<void> => {
  if (suffix(path) !== ".png") { throw new Error("Use the .png extension for a single frame export."); }
  await checkOutput(path, workspacePath);
  if (await exists(path)) {
    const entry = await lstat(path);
    if (!entry.isFile()) { throw new Error("Choose a regular PNG file."); }
  }
};

export { absolute, checkOutput, checkPNGOutput, requireNative, suffix };
