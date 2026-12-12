import { homedir } from "node:os";
import pathTools from "node:path";

const defaultStore = (): string => {
  const home = homedir();
  if (!pathTools.isAbsolute(home)) { throw new Error("Cannot determine an absolute home directory for the Ashtray store."); }
  return pathTools.join(home, ".ashtray");
};

const storeUsage = "Supply an absolute path after --store.";
const storeArguments = (args: readonly string[]): { root?: string; args: readonly string[] } | false => {
  if (args[0] !== "--store") { return { args }; }
  const [, root, ...rest] = args;
  if (!root || !pathTools.isAbsolute(root)) { return false; }
  return { args: rest, root };
};

export { defaultStore, storeArguments, storeUsage };
