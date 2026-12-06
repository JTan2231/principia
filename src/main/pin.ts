import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, lstat, readFile, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { isJsonObject } from "./private-json";

export const CODEX_VERSION = "0.174.0";
export const CODEX_TARGET = "aarch64-apple-darwin";

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a binary file stream.");
    hash.update(chunk);
  }
  return hash.digest("hex");
}

export async function verifyCodexPackage(directory: string): Promise<string> {
  const manifest: unknown = JSON.parse(await readFile(join(directory, "principia-pin.json"), "utf8"));
  if (!isJsonObject(manifest) || manifest.version !== CODEX_VERSION || manifest.target !== CODEX_TARGET) {
    throw new Error("The Codex package does not match the Principia pin.");
  }

  const files = manifest.files;
  if (!isJsonObject(files)) {
    throw new Error("The Codex package has an invalid manifest.");
  }
  for (const filename of ["bin/codex", "bin/codex-code-mode-host", "bin/codex-exec-server", "codex-path/rg", "codex-package.json"]) {
    if (!Object.hasOwn(files, filename)) {
      throw new Error(`The Codex package is missing ${filename}.`);
    }
  }

  const root = await realpath(directory);
  for (const [filename, digest] of Object.entries(files)) {
    if (
      !filename.split("/").every((part) => part !== "" && part !== "." && part !== "..") ||
      typeof digest !== "string" ||
      !/^[a-f0-9]{64}$/u.test(digest)
    ) {
      throw new Error("The Codex package has an invalid file entry.");
    }
    const path = join(root, filename);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Verify files one at a time to bound disk I/O and open handles.
    if (relative(root, await realpath(path)) !== filename || !(await lstat(path)).isFile()) {
      throw new Error(`The Codex package has an invalid file at ${filename}.`);
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- Finish each file's digest before opening the next file.
    if (await sha256File(path) !== digest) {
      throw new Error(`The Codex package failed verification for ${filename}.`);
    }
  }

  const binary = join(root, "bin/codex");
  await access(binary, constants.X_OK);
  return binary;
}
