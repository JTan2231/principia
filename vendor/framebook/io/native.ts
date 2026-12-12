import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { type Edits, type Frame, type Manifest, type Workspace, validateFrame } from "../core/model.js";
import { assetList, readAssets } from "./assets.js";
import { directory, exists, pngBytes, readJSON, requireUUID } from "./files.js";
import { renderPNG, verifyPNG } from "./png.js";

interface RecordEntry {
  id: string;
  name: string;
  comments: string;
}
interface Book {
  format: "framebook";
  version: 1;
  revision: string;
  frames: RecordEntry[];
}
export interface SaveOptions {
  createOnly?: boolean;
  expectedRevision?: string | null;
}
export interface SaveResult {
  revision: string;
  paths: string[];
}

function records(entries: RecordEntry[]): void {
  if (!Array.isArray(entries)) throw new Error("The workspace needs an ordered list of frames.");
  const ids = new Set<string>();
  for (const { id, name, comments } of entries) {
    requireUUID(id);
    if (ids.has(id.toLowerCase())) throw new Error("Each frame must have a unique UUID.");
    ids.add(id.toLowerCase());
    if (typeof name !== "string" || !name.trim() || typeof comments !== "string") {
      throw new Error("Each frame needs a name and a comments field.");
    }
  }
}

async function readBook(root: string): Promise<Book> {
  await directory(root);
  const book = await readJSON<Book>(join(root, "workspace.json"));
  if (book.format !== "framebook" || book.version !== 1)
    throw new Error("Unsupported Framebook workspace.");
  requireUUID(book.revision);
  records(book.frames);
  return book;
}

interface RecoveryRecord {
  format: "framebook-save";
  target: string;
  previousRevision: string;
}

export async function recoverInterruptedSave(root: string): Promise<void> {
  if (await exists(root)) return;
  const parent = dirname(root);
  const prefix = "." + basename(root) + "-save-";
  const matches: string[] = [];
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    if (
      !entry.isDirectory() ||
      !entry.name.startsWith(prefix) ||
      !/^[a-z0-9]{6}$/i.test(entry.name.slice(prefix.length))
    )
      continue;
    const staging = join(parent, entry.name);
    const previous = join(staging, "previous");
    const marker = join(staging, "recovery.json");
    if (!(await exists(marker)) || !(await exists(previous)) || !(await exists(join(staging, "next"))))
      continue;
    const record = await readJSON<RecoveryRecord>(marker);
    if (record.format !== "framebook-save" || record.target !== basename(root)) continue;
    if ((await readBook(previous)).revision !== record.previousRevision) {
      throw new Error(`The recovery record does not match the saved workspace at ${previous}.`);
    }
    matches.push(previous);
  }
  if (matches.length > 1)
    throw new Error(`Several interrupted saves contain a previous workspace: ${matches.join(", ")}`);
  // Keep the staged files for inspection. Only the identified previous package moves.
  if (matches.length === 1) await rename(matches[0], root);
}

export async function readNative(root: string): Promise<{ workspace: Workspace; revision: string }> {
  const book = await readBook(root);
  const frameDir = join(root, "frames");
  await directory(frameDir);
  const workspace: Workspace = [];
  for (const entry of book.frames) {
    const framePath = join(frameDir, entry.id);
    try {
      await directory(framePath);
      const manifest = await readJSON<Manifest>(join(framePath, "manifest.json"));
      const edits = await readJSON<Edits>(join(framePath, "edits.json"));
      const frame = {
        ...entry,
        manifest,
        edits,
        images: await readAssets(join(framePath, "assets"), manifest),
      };
      validateFrame(frame);
      workspace.push(frame);
    } catch (error) {
      throw new Error(
        `Cannot open frame ${entry.name}. ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  return { workspace, revision: book.revision };
}

function exportName(i: number, name: string): string {
  const slug = (name.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-").slice(0, 80) || "frame";
  return (i + 1).toString().padStart(3, "0") + "-" + slug + ".png";
}

async function writeJSON(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}

async function writeFrame(root: string, frame: Frame): Promise<void> {
  await mkdir(root);
  const assets = join(root, "assets");
  await mkdir(assets);
  for (const { name, dimensions } of assetList(frame.manifest)) {
    const bytes = pngBytes(frame.images[name]);
    await verifyPNG(bytes, dimensions);
    await writeFile(join(assets, name), bytes, { flag: "wx" });
  }
  await writeJSON(join(root, "manifest.json"), frame.manifest);
  await writeJSON(join(root, "edits.json"), frame.edits);
}

// Callers hold the package lock from before the first read through publication.
export async function writeNative(
  root: string,
  workspace: Workspace,
  options: SaveOptions,
): Promise<SaveResult> {
  const previous = await exists(root);
  if (previous && options.createOnly) throw new Error(`A workspace or file already exists at ${root}.`);
  const previousRevision = previous ? (await readBook(root)).revision : null;
  if (options.expectedRevision !== undefined && previousRevision !== options.expectedRevision) {
    throw new Error("The saved workspace changed. Reopen it or save your edits under a new name.");
  }
  const entries = workspace.map(({ id, name, comments }) => ({ id, name, comments }));
  records(entries);
  for (const frame of workspace) validateFrame(frame);
  const book: Book = { format: "framebook", version: 1, revision: randomUUID(), frames: entries };
  const transaction = await mkdtemp(join(dirname(root), "." + basename(root) + "-save-"));
  const staged = join(transaction, "next");
  const backup = join(transaction, "previous");
  const paths: string[] = [];
  let keepBackup = false;
  try {
    await mkdir(staged);
    await mkdir(join(staged, "frames"));
    await mkdir(join(staged, "exports"));
    await writeJSON(join(staged, "workspace.json"), book);
    for (const [i, frame] of workspace.entries()) {
      await writeFrame(join(staged, "frames", frame.id), frame);
      const filename = exportName(i, frame.name);
      await writeFile(join(staged, "exports", filename), await renderPNG(frame), { flag: "wx" });
      paths.push(join(root, "exports", filename));
    }
    if (previousRevision) {
      const record: RecoveryRecord = {
        format: "framebook-save",
        target: basename(root),
        previousRevision,
      };
      await writeJSON(join(transaction, "recovery.json"), record);
      await rename(root, backup);
    }
    try {
      await rename(staged, root);
    } catch (publishError) {
      if (previous) {
        try {
          await rename(backup, root);
        } catch {
          keepBackup = true;
          throw new Error(`Publication failed. The previous saved workspace is at ${backup}.`);
        }
      }
      throw publishError;
    }
  } finally {
    if (!keepBackup) {
      try {
        await rm(transaction, { recursive: true, force: true });
      } catch (error) {
        console.warn(`Could not remove temporary files at ${transaction}: ${error}`);
      }
    }
  }
  return { revision: book.revision, paths };
}
