import { exists, resolvedParent, sameIdentity } from "#src/filesystem/paths";
import { homedir } from "node:os";
import { isDefined } from "#src/shared/optional";
import { lstat } from "node:fs/promises";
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

// Save As can reach the open package through another spelling or a symlinked parent.
const samePackage = async (first: string, second: string): Promise<boolean> => {
  if (first === second) { return true; }
  if (!(await exists(second)) || !(await exists(first))) { return false; }
  const [current, target] = await Promise.all([lstat(first, { bigint: true }), lstat(second, { bigint: true })]);
  return sameIdentity(current, target);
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

export { absolute, checkOutput, checkPNGOutput, requireNative, samePackage, suffix };
