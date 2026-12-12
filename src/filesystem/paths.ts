import { lstat, realpath } from "node:fs/promises";
import { isMissingFile } from "./directories";
import nodePath from "node:path";

const containsFile = (root: string, file: string): boolean => {
  const relative = nodePath.relative(root, file);
  return Boolean(relative) && relative !== ".." && !relative.startsWith(`..${nodePath.sep}`) && !nodePath.isAbsolute(relative);
};

interface Identity {
  readonly dev: number | bigint;
  readonly ino: number | bigint;
}

const sameIdentity = (first: Identity, second: Identity): boolean => first.dev === second.dev && first.ino === second.ino;

const exists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isMissingFile(error)) { return false; }
    throw error;
  }
};

// Resolve the nearest existing ancestor before an operation creates the missing directories.
const resolvedParent = async (path: string): Promise<string> => {
  let current = nodePath.dirname(nodePath.resolve(path));
  const tail: string[] = [];
  // oxlint-disable-next-line eslint/no-await-in-loop -- Check each ancestor until the first existing directory.
  while (!(await exists(current))) {
    tail.unshift(nodePath.basename(current));
    current = nodePath.dirname(current);
  }
  return nodePath.join(await realpath(current), ...tail);
};

export { containsFile, exists, resolvedParent, sameIdentity };
