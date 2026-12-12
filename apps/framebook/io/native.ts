import type { Edits, Frame, Manifest, Size, Workspace } from "#framebook/core/model";
import { assetList, readAssets } from "./assets";
import { directory, errorMessage, exists, pngBytes, readJSON, requireUUID } from "./files";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { renderPNG, verifyPNG } from "./png";
import { isDefined } from "#src/shared/optional";
import nodePath from "node:path";
import { randomUUID } from "node:crypto";
import { validateFrame } from "#framebook/core/model";

const bookVersion = 1;
const firstPosition = 1;
const exportIndexWidth = 3;
const maxSlugLength = 80;
const jsonSpaces = 2;
const singleBackup = 1;

interface RecordEntry {
  readonly id: string;
  readonly name: string;
  readonly comments: string;
}
interface Book {
  readonly format: string;
  readonly version: number;
  readonly revision: string;
  readonly frames: readonly RecordEntry[];
}
interface SaveOptions {
  createOnly?: boolean;
  expectedRevision?: string | null;
}
interface SaveResult {
  revision: string;
  paths: string[];
}

const records = (entries: readonly RecordEntry[]): void => {
  if (!Array.isArray(entries)) { throw new TypeError("The workspace needs an ordered list of frames."); }
  const ids = new Set<string>();
  for (const { id, name, comments } of entries) {
    requireUUID(id);
    if (ids.has(id.toLowerCase())) { throw new Error("Each frame must have a unique UUID."); }
    ids.add(id.toLowerCase());
    if (typeof name !== "string" || !name.trim() || typeof comments !== "string") {
      throw new Error("Each frame needs a name and a comments field.");
    }
  }
};

const readBook = async (root: string): Promise<Book> => {
  await directory(root);
  const book = await readJSON<Book>(nodePath.join(root, "workspace.json"));
  if (book.format !== "framebook" || book.version !== bookVersion) {
    throw new Error("Unsupported Framebook workspace.");
  }
  requireUUID(book.revision);
  records(book.frames);
  return book;
};

interface RecoveryRecord {
  format: string;
  target: string;
  previousRevision: string;
}

const savePrefix = (root: string): string => `.${nodePath.basename(root)}-save-`;

const recoveryCandidate = async (root: string, staging: string): Promise<string | undefined> => {
  const previous = nodePath.join(staging, "previous");
  const marker = nodePath.join(staging, "recovery.json");
  if (await exists(marker) && await exists(previous) && await exists(nodePath.join(staging, "next"))) {
    const record = await readJSON<RecoveryRecord>(marker);
    if (record.format === "framebook-save" && record.target === nodePath.basename(root)) {
      const book = await readBook(previous);
      if (book.revision !== record.previousRevision) {
        throw new Error(`The recovery record does not match the saved workspace at ${previous}.`);
      }
      return previous;
    }
  }
  // oxlint-disable-next-line eslint/no-undefined -- An incomplete or unrelated transaction has no recovery candidate.
  return undefined;
};

const recoveryCandidates = async (root: string): Promise<string[]> => {
  const parent = nodePath.dirname(root);
  const prefix = savePrefix(root);
  const matches: string[] = [];
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith(prefix) && /^[a-zA-Z0-9]{6}$/u.test(entry.name.slice(prefix.length))) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Check one transaction at a time under the workspace lock.
      const previous = await recoveryCandidate(root, nodePath.join(parent, entry.name));
      if (isDefined(previous)) { matches.push(previous); }
    }
  }
  return matches;
};

const recoverInterruptedSave = async (root: string): Promise<void> => {
  if (await exists(root)) { return; }
  const matches = await recoveryCandidates(root);
  if (matches.length > singleBackup) {
    throw new Error(`Several interrupted saves contain a previous workspace: ${matches.join(", ")}`);
  }
  // Keep the staged files for inspection. Only the identified previous package moves.
  if (matches.length === singleBackup) { await rename(matches[0], root); }
};

const readFrame = async (framePath: string, entry: RecordEntry): Promise<Frame> => {
  try {
    await directory(framePath);
    const manifest = await readJSON<Manifest>(nodePath.join(framePath, "manifest.json"));
    const edits = await readJSON<Edits>(nodePath.join(framePath, "edits.json"));
    const images = await readAssets(nodePath.join(framePath, "assets"), manifest);
    const frame = { ...entry, edits, images, manifest };
    validateFrame(frame);
    return frame;
  } catch (error) {
    throw new Error(`Cannot open frame ${entry.name}. ${errorMessage(error)}`, { cause: error });
  }
};

const readNative = async (root: string): Promise<{ workspace: Workspace; revision: string }> => {
  const book = await readBook(root);
  const frameDir = nodePath.join(root, "frames");
  await directory(frameDir);
  const workspace: Workspace = [];
  for (const entry of book.frames) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Bound memory use while loading frames in order.
    workspace.push(await readFrame(nodePath.join(frameDir, entry.id), entry));
  }
  return { revision: book.revision, workspace };
};

const exportName = (index: number, name: string): string => {
  const slug = (name.toLowerCase().match(/[a-z0-9]+/gu) ?? []).join("-").slice(0, maxSlugLength) || "frame";
  const position = (index + firstPosition).toString().padStart(exportIndexWidth, "0");
  return `${position}-${slug}.png`;
};

const writeJSON = async (path: string, value: unknown): Promise<void> => {
  // oxlint-disable-next-line unicorn/no-null -- Pretty-print all fields without a replacer.
  await writeFile(path, `${JSON.stringify(value, null, jsonSpaces)}\n`, { flag: "wx" });
};

const writeAsset = async (path: string, image: string, dimensions: Readonly<Size>): Promise<void> => {
  const bytes = pngBytes(image);
  await verifyPNG(bytes, dimensions);
  await writeFile(path, bytes, { flag: "wx" });
};

const writeFrame = async (root: string, frame: Frame): Promise<void> => {
  await mkdir(root);
  const assets = nodePath.join(root, "assets");
  await mkdir(assets);
  for (const { name, dimensions } of assetList(frame.manifest)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Verify and write one image at a time to bound memory use.
    await writeAsset(nodePath.join(assets, name), frame.images[name], dimensions);
  }
  await writeJSON(nodePath.join(root, "manifest.json"), frame.manifest);
  await writeJSON(nodePath.join(root, "edits.json"), frame.edits);
};

const checkRevision = async (root: string, options: Readonly<SaveOptions>): Promise<string | null> => {
  // oxlint-disable-next-line unicorn/no-null -- A new workspace has no previous revision.
  let previous: string | null = null;
  if (await exists(root)) {
    if (options.createOnly === true) { throw new Error(`A workspace or file already exists at ${root}.`); }
    const book = await readBook(root);
    previous = book.revision;
  }
  if (isDefined(options.expectedRevision) && previous !== options.expectedRevision) {
    throw new Error("The saved workspace changed. Reopen it or save your edits under a new name.");
  }
  return previous;
};

const workspaceBook = (workspace: readonly Frame[]): Book => {
  const entries = workspace.map(({ id, name, comments }) => ({ comments, id, name }));
  records(entries);
  for (const frame of workspace) { validateFrame(frame); }
  return { format: "framebook", frames: entries, revision: randomUUID(), version: bookVersion };
};

const stageFrame = async (staged: string, frame: Frame, filename: string): Promise<void> => {
  await writeFrame(nodePath.join(staged, "frames", frame.id), frame);
  await writeFile(nodePath.join(staged, "exports", filename), await renderPNG(frame), { flag: "wx" });
};

interface Transaction {
  readonly root: string;
  readonly staged: string;
  readonly folder: string;
  readonly previous: string | null;
}

const stageWorkspace = async (
  { root, staged }: Transaction, book: Book, workspace: readonly Frame[],
): Promise<string[]> => {
  const paths: string[] = [];
  await mkdir(staged);
  await mkdir(nodePath.join(staged, "frames"));
  await mkdir(nodePath.join(staged, "exports"));
  await writeJSON(nodePath.join(staged, "workspace.json"), book);
  for (const [index, frame] of workspace.entries()) {
    const filename = exportName(index, frame.name);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Finish each export before allocating another canvas.
    await stageFrame(staged, frame, filename);
    paths.push(nodePath.join(root, "exports", filename));
  }
  return paths;
};

const backUp = async (root: string, transaction: string, previousRevision: string): Promise<void> => {
  const record: RecoveryRecord = { format: "framebook-save", previousRevision, target: nodePath.basename(root) };
  await writeJSON(nodePath.join(transaction, "recovery.json"), record);
  await rename(root, nodePath.join(transaction, "previous"));
};

const cleanup = async (transaction: string): Promise<void> => {
  try {
    await rm(transaction, { force: true, recursive: true });
  } catch (error) {
    // oxlint-disable-next-line eslint/no-console -- Report leftover files without masking the publication result.
    console.warn(`Could not remove temporary files at ${transaction}: ${String(error)}`);
  }
};

class BackupError extends Error {
  public override readonly name = "BackupError";
}

const publish = async ({ root, folder, staged, previous }: Transaction): Promise<void> => {
  if (previous !== null) { await backUp(root, folder, previous); }
  try {
    await rename(staged, root);
  } catch (publishError) {
    if (previous !== null) {
      const backup = nodePath.join(folder, "previous");
      try {
        await rename(backup, root);
      } catch (error) {
        throw new BackupError(`Publication failed. The previous saved workspace is at ${backup}.`, { cause: error });
      }
    }
    throw publishError;
  }
};

const saveTransaction = async (transaction: Transaction, book: Book, workspace: readonly Frame[]): Promise<SaveResult> => {
  let keepBackup = false;
  try {
    const paths = await stageWorkspace(transaction, book, workspace);
    await publish(transaction);
    return { paths, revision: book.revision };
  } catch (error) {
    keepBackup = error instanceof BackupError;
    throw error;
  } finally {
    if (!keepBackup) { await cleanup(transaction.folder); }
  }
};

// Callers hold the package lock from before the first read through publication.
const writeNative = async (
  root: string, workspace: readonly Frame[], options: Readonly<SaveOptions>,
): Promise<SaveResult> => {
  const previous = await checkRevision(root, options);
  const book = workspaceBook(workspace);
  const folder = await mkdtemp(nodePath.join(nodePath.dirname(root), savePrefix(root)));
  return saveTransaction({ folder, previous, root, staged: nodePath.join(folder, "next") }, book, workspace);
};

export { readNative, recoverInterruptedSave, writeNative, type SaveOptions, type SaveResult };
