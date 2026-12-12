import { ashtrayChatsDirectory, ashtrayDirectory, codexDirectory } from "../../src/profile/locations";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const directoryExists = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
};

const hasProfileData = async (path: string): Promise<boolean> =>
  await directoryExists(codexDirectory(path)) ||
  await directoryExists(ashtrayChatsDirectory(path)) ||
  await directoryExists(ashtrayDirectory(path));

export const selectProfile = async (path?: string): Promise<string> => {
  if (path !== undefined) {
    const profile = resolve(path);
    if (!path.trim() || !(await hasProfileData(profile))) {
      throw new Error("--profile must name a Principia application data directory with saved Codex or Ashtray data.");
    }
    return profile;
  }

  const root = join(homedir(), "Library", "Application Support", "dev.principia.chat");
  if (!(await directoryExists(root))) {
    throw new Error(`No Principia profiles found under ${root}. Use --profile PATH.`);
  }
  const profiles: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const candidate = join(root, entry.name);
      if (await hasProfileData(candidate)) {
        profiles.push(candidate);
      }
    }
  }
  if (profiles.length === 1) {
    return profiles[0];
  }
  if (profiles.length === 0) {
    throw new Error(`No Principia profiles found under ${root}. Use --profile PATH.`);
  }
  throw new Error(`Use --profile PATH to select a Principia profile. Found ${profiles.sort().join(", ")}.`);
};
