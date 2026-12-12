import type { Matrix, RecordKind } from "../core/model";
import { checkName, emptyMatrix, isName, validate } from "../core/model";
import { encode, parseDocument } from "../core/codec";
import { hasCode, locked } from "./lock";
import { link, lstat, open, readFile, readdir, rename, stat, unlink } from "node:fs/promises";
import pathTools from "node:path";

interface RecordKey {
  readonly type: RecordKind;
  readonly name: string;
}

const privateFile = 0o600;
const suffix = ".json";
const directory = (root: string, type: RecordKind): string => {
  if (!pathTools.isAbsolute(root)) { throw new Error("Supply an absolute path for the Ashtray store."); }
  if (type === "draft") { return root; }
  return pathTools.join(root, "observations");
};
const message = (error: unknown): string => {
  if (error instanceof Error) { return error.message; }
  return String(error);
};
const missing = (type: RecordKind, name: string): Error => new Error(`${type} '${name}' does not exist`);
const used = (type: RecordKind, name: string): Error => new Error(`${type} '${name}' already exists`);
// oxlint-disable-next-line typescript/prefer-readonly-parameter-types -- TextDecoder reads the supplied byte view without modification.
const decodeText = (bytes: Readonly<Uint8Array>): string => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);

const list = async (root: string, type: RecordKind): Promise<string[]> => {
  const folder = directory(root, type);
  return locked(folder, false, async () => {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries.filter((entry: Readonly<{ name: string; isFile: () => boolean }>) => entry.isFile() && entry.name.endsWith(suffix))
        .map((entry: Readonly<{ name: string }>) => entry.name.slice(0, -suffix.length)).filter(name => isName(name)).toSorted();
    } catch (error) {
      if (hasCode(error, "ENOENT")) { return []; }
      throw error;
    }
  });
};
const checked = (context: string, operation: () => Matrix): Matrix => {
  try {
    return operation();
  } catch (error) {
    throw new Error(`${context}: ${message(error)}`, { cause: error });
  }
};
const readDocument = (type: RecordKind, name: string, { source, path }: Readonly<{ source: string; path?: string }>): Matrix => {
  let context = `read ${type} JSON`;
  if (typeof path === "string") { context = `read ${type} from ${path}`; }
  const matrix = checked(context, () => parseDocument(type, source));
  return checked(`invalid ${type} '${name}'`, () => validate(matrix));
};
const load = async (root: string, { name, type }: RecordKey): Promise<Matrix> => {
  const path = pathTools.join(directory(root, type), checkName(name) + suffix);
  const bytes = await readFile(path).catch((error: unknown): never => {
    if (hasCode(error, "ENOENT")) { throw missing(type, name); }
    throw new Error(`open ${path}: ${message(error)}`, { cause: error });
  });
  return readDocument(type, name, { path, source: decodeText(bytes) });
};
const exists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (hasCode(error, "ENOENT")) { return false; }
    throw error;
  }
};
// oxlint-disable-next-line eslint/max-statements -- Close and remove only the temporary file that this transaction created.
const publish = async (path: string, source: string, replace: boolean): Promise<void> => {
  const temporary = pathTools.join(pathTools.dirname(path), `.ashtray-${crypto.randomUUID()}`);
  const file = await open(temporary, "wx", privateFile);
  try {
    try {
      await file.writeFile(source);
      await file.sync();
    } finally {
      await file.close();
    }
    if (replace) {
      await rename(temporary, path);
      return;
    }
    await link(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => false);
    throw error;
  }
  await unlink(temporary);
};
interface Claim {
  readonly mode: "claim";
  readonly json: string;
  readonly readExisting: (path: string, options: Readonly<{ maxBytes: number; message: string }>) => Promise<Buffer>;
}
const existingClaim = async (path: string, claim: Claim, label: string): Promise<boolean> => {
  const expected = Buffer.from(claim.json);
  const conflict = `The Ashtray ${label} already exists with different content.`;
  try {
    const bytes = await claim.readExisting(path, { maxBytes: expected.length, message: conflict });
    if (!bytes.equals(expected)) { throw new Error(conflict); }
    return true;
  } catch (error) {
    if (hasCode(error, "ENOENT")) { return false; }
    throw error;
  }
};
type Save = Claim | { readonly mode: "create"; readonly json?: never } | { readonly mode: "set"; readonly json: string };
const save = async (root: string, { name, type }: RecordKey, options: Save): Promise<void> => {
  const folder = directory(root, type);
  const path = pathTools.join(folder, checkName(name) + suffix);
  const source = options.json ?? encode(emptyMatrix(type));
  readDocument(type, name, { source });
  // A completed desktop save can be retried even if the store is now read-only.
  const claimed = async (): Promise<boolean> => options.mode === "claim" && await existingClaim(path, options, `${type} ${name}`);
  if (await claimed()) { return; }
  await locked(folder, true, async () => {
    try {
      await publish(path, source, options.mode === "set");
    } catch (error) {
      if (!hasCode(error, "EEXIST")) { throw error; }
      if (await claimed()) { return; }
      throw used(type, name);
    }
  });
};
const renameFile = async (source: string, { name, type }: RecordKey, destination: string): Promise<void> => {
  const target = pathTools.join(pathTools.dirname(source), destination + suffix);
  const info = await stat(source);
  if (!info.isFile()) { throw missing(type, name); }
  if (await exists(target)) { throw used(type, destination); }
  await rename(source, target);
};
const move = async (root: string, { name, type }: RecordKey, destination?: string): Promise<void> => {
  const folder = directory(root, type);
  const path = pathTools.join(folder, checkName(name) + suffix);
  if (typeof destination === "string") { checkName(destination); }
  await locked(folder, true, async () => {
    try {
      if (typeof destination !== "string") { await unlink(path); return; }
      await renameFile(path, { name, type }, destination);
    } catch (error) {
      if (hasCode(error, "ENOENT")) { throw missing(type, name); }
      throw error;
    }
  });
};
const update = async (root: string, { name, type }: RecordKey, edit: (matrix: Matrix) => Matrix): Promise<Matrix> => {
  const folder = directory(root, type);
  const path = pathTools.join(folder, checkName(name) + suffix);
  return locked(folder, true, async () => {
    const updated = validate(edit(await load(root, { name, type })));
    await publish(path, encode(updated), true);
    return updated;
  });
};
export { type RecordKey, decodeText, list, load, message, move, save, update };
