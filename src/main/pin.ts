import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, lstat, readFile, realpath } from "node:fs/promises";
import { join, relative } from "node:path";

export const CODEX_COMMIT = "a4f5ee362b77f5d11d0ddd4a82d408f2d8fe08dc";
export const CODEX_TARGET = "aarch64-apple-darwin";

export async function verifyCodexPackage(directory: string): Promise<string> {
  const manifest = JSON.parse(await readFile(join(directory, "principia-pin.json"), "utf8"));
  if (manifest?.commit !== CODEX_COMMIT || manifest?.target !== CODEX_TARGET) {
    throw new Error("The Codex package does not match the Principia pin.");
  }

  const files = manifest.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) {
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
      !filename.split("/").every((part) => part && part !== "." && part !== "..") ||
      typeof digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(digest)
    ) {
      throw new Error("The Codex package has an invalid file entry.");
    }
    const path = join(root, filename);
    if (relative(root, await realpath(path)) !== filename || !(await lstat(path)).isFile()) {
      throw new Error(`The Codex package has an invalid file at ${filename}.`);
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk);
    }
    if (hash.digest("hex") !== digest) {
      throw new Error(`The Codex package failed verification for ${filename}.`);
    }
  }

  const binary = join(root, "bin/codex");
  await access(binary, constants.X_OK);
  return binary;
}
