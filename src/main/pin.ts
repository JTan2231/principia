import { access, lstat, readFile, realpath } from "node:fs/promises";
import { constants, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { isJsonObject } from "./private-json";
import nodePath from "node:path";

const CODEX_VERSION = "0.177.3";
const CODEX_TARGET = "aarch64-apple-darwin";

const sha256File = async (path: string): Promise<string> => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    if (!Buffer.isBuffer(chunk)) {
      throw new TypeError("Expected a binary file stream.");
    }
    hash.update(chunk);
  }
  return hash.digest("hex");
};

const packageEntries = async (directory: string): Promise<Record<string, unknown>> => {
  const manifest: unknown = JSON.parse(await readFile(nodePath.join(directory, "principia-pin.json"), "utf8"));
  if (!isJsonObject(manifest) || manifest.version !== CODEX_VERSION || manifest.target !== CODEX_TARGET) {
    throw new Error("The Codex package does not match the Principia pin.");
  }

  const { files } = manifest;
  if (!isJsonObject(files)) {
    throw new Error("The Codex package has an invalid manifest.");
  }
  for (const filename of ["bin/codex", "bin/codex-code-mode-host", "bin/codex-exec-server", "codex-path/rg", "codex-package.json"]) {
    if (!Object.hasOwn(files, filename)) {
      throw new Error(`The Codex package is missing ${filename}.`);
    }
  }
  return files;
};

const verifyEntry = async (root: string, filename: string, digest: unknown): Promise<void> => {
  if (
    !filename.split("/").every((part) => part !== "" && part !== "." && part !== "..") ||
    typeof digest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(digest)
  ) {
    throw new Error("The Codex package has an invalid file entry.");
  }
  const path = nodePath.join(root, filename);
  const physical = await realpath(path);
  const metadata = await lstat(path);
  if (nodePath.relative(root, physical) !== filename || !metadata.isFile()) {
    throw new Error(`The Codex package has an invalid file at ${filename}.`);
  }
  if ((await sha256File(path)) !== digest) {
    throw new Error(`The Codex package failed verification for ${filename}.`);
  }
};

const verifyCodexPackage = async (directory: string): Promise<string> => {
  const files = await packageEntries(directory);
  const root = await realpath(directory);
  for (const [filename, digest] of Object.entries(files)) {
    // oxlint-disable-next-line no-await-in-loop -- Hash one bundled executable at a time to limit open streams.
    await verifyEntry(root, filename, digest);
  }
  const binary = nodePath.join(root, "bin/codex");
  await access(binary, constants.X_OK);
  return binary;
};

export { CODEX_TARGET, CODEX_VERSION, sha256File, verifyCodexPackage };
