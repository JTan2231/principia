import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CODEX_TARGET, CODEX_VERSION, sha256File, verifyCodexPackage } from "../src/main/pin";
import { isMissingFile } from "../src/main/private-json";

const root = resolve(import.meta.dir, "..");
const buildDir = Bun.env.PRINCIPIA_CODEX_BUILD_DIR;
const local = resolve(buildDir === undefined || buildDir === "" ? join(root, ".local") : buildDir);
const destination = join(local, "codex");
const archiveUrl = `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${CODEX_TARGET}.tar.gz`;
const archiveDigest = "60613f4f92d319ffc3065b8c07bb1339069eaec7b8e29050c69aed1f59224ef5";

async function addDigests(directory: string, files: Record<string, string>, prefix = "") {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const relativePath = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Walk the package serially to limit open files.
      await addDigests(path, files, `${relativePath}/`);
    } else if (entry.isFile()) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Hash one file at a time.
      files[relativePath] = await sha256File(path);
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
    process.stdout.write(`Verified the existing pinned Codex package at ${destination}.\n`);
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
    if (await sha256File(archive) !== archiveDigest) throw new Error("The Codex release checksum does not match.");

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
    const files = Object.fromEntries(Object.entries(digests).toSorted(([left], [right]) => left.localeCompare(right)));
    const manifest = { version: CODEX_VERSION, target: CODEX_TARGET, files };
    await writeFile(join(packageDirectory, "principia-pin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await verifyCodexPackage(packageDirectory);

    const previous = join(staging, "previous");
    const movedPrevious = await rename(destination, previous).then(() => true).catch((error: unknown) => {
      if (!isMissingFile(error)) throw error;
      return false;
    });
    try {
      await rename(packageDirectory, destination);
    } catch (error) {
      if (movedPrevious) await rename(previous, destination);
      throw error;
    }
    process.stdout.write(`Prepared the pinned Codex package at ${destination}.\n`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

try {
  await prepare();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
