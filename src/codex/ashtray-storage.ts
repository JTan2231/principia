import type { AshtrayDraft, AshtrayObservation } from "#src/shared/ashtray";
import { FIRST_ENTRY_ID, JSON_INDENT, draftFields, parseDraft } from "./ashtray-schema";
import { lstat, readFile } from "node:fs/promises";
import type { DeepReadonly } from "#src/shared/readonly";
import { hasText } from "#src/shared/text";
import { homedir } from "node:os";
import { isObject } from "./rpc-requests";
import { parseObservation } from "./observation-schema";
import pathTools from "node:path";
import { randomUUID } from "node:crypto";

const LAST_CONNECTION = -1;

type RecordKind = "draft" | "observation";
interface Destination {
  readonly home: string;
  readonly kind: RecordKind;
  readonly name: string;
  readonly json: string;
  readonly path: string;
}

const runAshtray = async (command: readonly string[], input?: string): Promise<void> => {
  let stdin: "ignore" | Blob = "ignore";
  if (typeof input === "string") {
    stdin = new Blob([input]);
  }
  const child = Bun.spawn([...command], {
    stderr: "pipe",
    stdin,
    stdout: "ignore",
  });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || `Ashtray exited with status ${exitCode}.`);
  }
};

const statRecord = async (destination: string): Promise<Awaited<ReturnType<typeof lstat>> | undefined> => {
  try {
    return await lstat(destination);
  } catch (error) {
    if (isObject(error) && error.code === "ENOENT") {
      // oxlint-disable-next-line eslint/no-undefined -- A missing destination allows the store to claim the name.
      return undefined;
    }
    throw error;
  }
};

const recordExists = async ({ path, json, kind, name }: Destination): Promise<boolean> => {
  const existing = await statRecord(path);
  if (!existing) {
    return false;
  }
  if (existing.isFile() && (await readFile(path, "utf8")) === json) {
    return true;
  }
  throw new Error(`The Ashtray ${kind} ${name} already exists with different content.`);
};

const ashtrayBinary = ({ home, kind }: Destination): string => {
  const path = [Bun.env.PATH, pathTools.join(home, ".local", "bin"), pathTools.join(home, ".cargo", "bin")]
    .filter(Boolean)
    .join(pathTools.delimiter);
  const binary = Bun.which("ashtray", { PATH: path });
  if (!hasText(binary)) {
    throw new Error(`Install Ashtray to save this ${kind}, then retry.`);
  }

  return binary;
};

const deleteStaging = async (binary: string, kind: RecordKind, staging: string): Promise<void> => {
  try {
    await runAshtray([binary, kind, "delete", staging]);
  } catch {
    // Cleanup is best effort. Preserve the save failure if the destination is missing.
  }
};

const saveRecord = async (destination: Destination): Promise<void> => {
  if (await recordExists(destination)) {
    return;
  }
  const binary = ashtrayBinary(destination);
  const staging = `principia-pending-${randomUUID()}`;
  try {
    await runAshtray([binary, destination.kind, "set", staging, "--json", "-"], destination.json);
    // Ashtray claims an unused destination under the store lock.
    await runAshtray([binary, destination.kind, "rename", staging, destination.name]);
  } catch (error) {
    await deleteStaging(binary, destination.kind, staging);
    if (!(await recordExists(destination))) {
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
      next_change_id: draft.changes.length + FIRST_ENTRY_ID,
      systems: draft.systems,
    },
    draftFields,
    JSON_INDENT,
  )}\n`;
  const home = homedir();
  const path = pathTools.join(home, ".ashtray", `${draft.name}.json`);
  await saveRecord({ home, json, kind: "draft", name: draft.name, path });
  return draft;
};

const saveAshtrayObservation = async (threadId: string, text: string): Promise<AshtrayObservation> => {
  const observation: DeepReadonly<AshtrayObservation> = parseObservation(text, threadId);
  const home = homedir();
  for (const [layer, name] of Object.entries(observation.matrices)) {
    const connections = observation.connections.filter(entry => entry.layer === layer).map(({ description, id, pair }) =>
      ({ description, id, pair }));
    const nextId = (connections.at(LAST_CONNECTION)?.id ?? 0) + FIRST_ENTRY_ID;
    const json = `${JSON.stringify({
      connections, next_connection_id: nextId, systems: observation.systems,
    }, ["systems", "connections", "next_connection_id", "id", "pair", "description"], JSON_INDENT)}\n`;
    const path = pathTools.join(home, ".ashtray", "observations", `${name}.json`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Save each layer before attempting the next layer.
    await saveRecord({ home, json, kind: "observation", name, path });
  }
  return observation;
};

export { saveAshtrayDraft, saveAshtrayObservation };
