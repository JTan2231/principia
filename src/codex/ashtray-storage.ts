import { FIRST_CHANGE_ID, JSON_INDENT, draftFields, parseDraft } from "./ashtray-schema";
import { lstat, readFile } from "node:fs/promises";
import type { AshtrayDraft } from "#src/shared/ashtray";
import { hasText } from "#src/shared/text";
import { homedir } from "node:os";
import { isObject } from "./rpc-requests";
import pathTools from "node:path";
import { randomUUID } from "node:crypto";

const runAshtray = async (binary: string, args: readonly string[], input?: string): Promise<void> => {
  let stdin: "ignore" | Blob = "ignore";
  if (typeof input === "string") {
    stdin = new Blob([input]);
  }
  const child = Bun.spawn([binary, "draft", ...args], {
    stderr: "pipe",
    stdin,
    stdout: "ignore",
  });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || `Ashtray exited with status ${exitCode}.`);
  }
};

const statDraft = async (destination: string): Promise<Awaited<ReturnType<typeof lstat>> | undefined> => {
  try {
    return await lstat(destination);
  } catch (error) {
    if (isObject(error) && error.code === "ENOENT") {
      // oxlint-disable-next-line eslint/no-undefined -- A missing destination allows the draft store to claim the name.
      return undefined;
    }
    throw error;
  }
};
const draftExists = async (destination: string, json: string, name: string): Promise<boolean> => {
  const existing = await statDraft(destination);
  if (!existing) {
    return false;
  }
  if (existing.isFile() && (await readFile(destination, "utf8")) === json) {
    return true;
  }
  throw new Error(`The Ashtray draft ${name} already exists with different content.`);
};
const ashtrayBinary = (home: string): string => {
  const path = [Bun.env.PATH, pathTools.join(home, ".local", "bin"), pathTools.join(home, ".cargo", "bin")]
    .filter(Boolean)
    .join(pathTools.delimiter);
  const binary = Bun.which("ashtray", { PATH: path });
  if (!hasText(binary)) {
    throw new Error("Install Ashtray to save this draft, then retry.");
  }

  return binary;
};
const deleteStaging = async (binary: string, staging: string): Promise<void> => {
  try {
    await runAshtray(binary, ["delete", staging]);
  } catch {
    // Cleanup is best effort. Preserve the rename failure if the destination is missing.
  }
};
// Ashtray claims an unused destination under the store lock when renaming the staged draft.
const saveNewDraft = async ({
  destination,
  home,
  json,
  name,
}: Readonly<{ destination: string; home: string; json: string; name: string }>): Promise<void> => {
  const binary = ashtrayBinary(home);
  const staging = `principia-pending-${randomUUID()}`;
  await runAshtray(binary, ["set", staging, "--json", "-"], json);
  try {
    await runAshtray(binary, ["rename", staging, name]);
  } catch (error) {
    await deleteStaging(binary, staging);
    if (!(await draftExists(destination, json, name))) {
      throw error;
    }
  }
};
const saveAshtrayDraft = async (threadId: string, text: string): Promise<AshtrayDraft> => {
  const draft = parseDraft(text, threadId);
  const json = `${JSON.stringify(
    {
      changes: draft.changes,
      layers: draft.layers,
      next_change_id: draft.changes.length + FIRST_CHANGE_ID,
      systems: draft.systems,
    },
    draftFields,
    JSON_INDENT,
  )}\n`;
  const home = homedir();
  const destination = pathTools.join(home, ".ashtray", `${draft.name}.json`);

  if (!(await draftExists(destination, json, draft.name))) {
    await saveNewDraft({ destination, home, json, name: draft.name });
  }
  return draft;
};
export { saveAshtrayDraft };
