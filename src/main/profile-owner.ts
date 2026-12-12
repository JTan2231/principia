// oxlint-disable node/no-sync -- Establish the desktop profile identity before starting any child process.
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isMissingFile } from "#src/filesystem/directories";
import nodePath from "node:path";
import { teleteRuntime } from "./telete-runtime";

// Publish a complete identifier even when two desktop instances first open the same profile.
// oxlint-disable-next-line eslint/max-statements -- The link publishes a complete identifier before the temporary file is removed.
const profileOwner = (directory: string): string => {
  const path = nodePath.join(directory, "owner-id");
  try {
    const id = readFileSync(path, "utf8");
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(id)) { throw new Error("Invalid Principia profile identifier."); }
    return id;
  } catch (error) {
    if (!isMissingFile(error)) { throw error; }
  }
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const id = crypto.randomUUID();
  const temporary = nodePath.join(directory, id);
  writeFileSync(temporary, id, { flag: "wx", mode: 0o600 });
  try {
    linkSync(temporary, path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) { throw error; }
    return profileOwner(directory);
  } finally {
    rmSync(temporary);
  }
  return id;
};

const profileRuntime = (directory: string, bundled: string): { owner: string; binary: () => Promise<string> } => {
  const owner = profileOwner(directory);
  Bun.env.PRINCIPIA_OWNER_PROFILE = owner;
  // A desktop launch starts a new ownership tree, including when CI launched the application.
  delete Bun.env.TELETE_CONTEXT;
  delete Bun.env.TELETE_WAKE_CONTEXT;
  delete Bun.env.PRINCIPIA_OWNER_THREAD;
  delete Bun.env.CODEX_THREAD_ID;
  delete Bun.env.PRINCIPIA_TELETE_CLI;
  const binary = async (): Promise<string> => {
    const path = await teleteRuntime(directory, bundled);
    Bun.env.PRINCIPIA_TELETE_CLI = path;
    return path;
  };
  return { binary, owner };
};

export { profileRuntime };
