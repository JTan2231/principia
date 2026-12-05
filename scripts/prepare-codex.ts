import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CODEX_TARGET, CODEX_VERSION, verifyCodexPackage } from "../src/main/pin";

const root = resolve(import.meta.dir, "..");
const local = resolve(process.env.PRINCIPIA_CODEX_BUILD_DIR || join(root, ".local"));
const destination = join(local, "codex");
const archiveUrl = `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${CODEX_TARGET}.tar.gz`;
const archiveDigest = "60613f4f92d319ffc3065b8c07bb1339069eaec7b8e29050c69aed1f59224ef5";

async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function addDigests(directory: string, files: Record<string, string>, prefix = "") {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const relativePath = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      await addDigests(path, files, `${relativePath}/`);
    } else if (entry.isFile()) {
      files[relativePath] = await digest(path);
    } else {
      throw new Error(`Unexpected entry in the Codex package at ${relativePath}.`);
    }
  }
}

async function prepare() {
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error(`Prepare the first release on an Apple silicon Mac (${CODEX_TARGET}).`);
  }
  if (await verifyCodexPackage(destination).catch(() => null)) {
    console.log(`Verified the existing pinned Codex package at ${destination}.`);
    return;
  }

  await mkdir(local, { recursive: true });
  const staging = await mkdtemp(join(local, "codex-stage-"));
  const packageDirectory = join(staging, "package");

  try {
    const archive = join(staging, "codex.tar.gz");
    const download = Bun.spawn(
      ["curl", "--fail", "--location", "--silent", "--show-error", "--retry", "2", "--output", archive, archiveUrl],
      { stderr: "inherit" },
    );
    if (await download.exited) throw new Error("Could not download the pinned Codex release.");
    if (await digest(archive) !== archiveDigest) throw new Error("The Codex release checksum does not match.");

    await mkdir(packageDirectory);
    // Principia ships without the optional voice runtime.
    const extract = Bun.spawn(
      ["tar", "-xzf", archive, "-C", packageDirectory, "bin", "codex-path", "codex-package.json"],
      { stderr: "inherit" },
    );
    if (await extract.exited) throw new Error("Could not extract the pinned Codex release.");
    await mkdir(join(packageDirectory, "codex-resources"));

    const licenses = join(packageDirectory, "licenses");
    await mkdir(licenses);
    await cp(join(root, "legal", "codex"), join(licenses, "codex"), { recursive: true });
    await cp(join(root, "legal", "ripgrep"), join(licenses, "ripgrep"), { recursive: true });
    const digests: Record<string, string> = {};
    await addDigests(packageDirectory, digests);
    const files = Object.fromEntries(Object.entries(digests).sort(([a], [b]) => a.localeCompare(b)));
    const manifest = { version: CODEX_VERSION, target: CODEX_TARGET, files };
    await writeFile(join(packageDirectory, "principia-pin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await verifyCodexPackage(packageDirectory);

    const previous = join(staging, "previous");
    const movedPrevious = await rename(destination, previous).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    });
    try {
      await rename(packageDirectory, destination);
    } catch (error) {
      if (movedPrevious) await rename(previous, destination);
      throw error;
    }
    console.log(`Prepared the pinned Codex package at ${destination}.`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

try {
  await prepare();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
