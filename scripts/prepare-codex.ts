import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CODEX_COMMIT, CODEX_TARGET, verifyCodexPackage } from "../src/main/pin";

const root = resolve(import.meta.dir, "..");
const local = resolve(process.env.PRINCIPIA_CODEX_BUILD_DIR || join(root, ".local"));
const destination = join(local, "codex");
const source = resolve(process.env.PRINCIPIA_CODEX_SOURCE || join(homedir(), "rust", "codex"));

function git(args: string[]): string {
  const result = Bun.spawnSync(["git", "-C", source, ...args], { stderr: "inherit" });
  if (result.exitCode !== 0) {
    throw new Error(`Cannot read the pinned Codex checkout at ${source}.`);
  }
  return result.stdout.toString().trim();
}

function checkSource() {
  const commit = git(["rev-parse", "HEAD"]);
  if (commit !== CODEX_COMMIT) {
    throw new Error(`Expected Codex commit ${CODEX_COMMIT} at ${source}. Found ${commit}.`);
  }
  if (git(["status", "--porcelain=v1", "--untracked-files=all"])) {
    throw new Error(`Use a clean Codex checkout at ${source} to build the pinned package.`);
  }
}

async function addDigests(directory: string, files: Record<string, string>, prefix = "") {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const relativePath = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      await addDigests(path, files, `${relativePath}/`);
    } else if (entry.isFile()) {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      files[relativePath] = hash.digest("hex");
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

  checkSource();
  await mkdir(local, { recursive: true });
  const staging = await mkdtemp(join(local, "codex-stage-"));
  const packageDirectory = join(staging, "package");

  try {
    // The upstream builder accepts a Cargo path but has no option to pass --locked.
    const cargo = join(staging, "cargo-locked");
    await writeFile(cargo, '#!/bin/sh\nexec cargo "$@" --locked\n', { mode: 0o755 });

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${join(homedir(), ".cargo", "bin")}:${process.env.PATH || "/usr/bin:/bin"}`,
      CODEX_REPO_ROOT: source,
      CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR || join(local, "cargo-target"),
      CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || "4",
      CARGO_INCREMENTAL: "0",
      CARGO_NET_GIT_FETCH_WITH_CLI: "true",
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONUNBUFFERED: "1",
      SSL_CERT_FILE: process.env.SSL_CERT_FILE || "/etc/ssl/cert.pem",
    };
    delete env.RUSTUP_TOOLCHAIN;
    delete env.RUSTY_V8_ARCHIVE;
    delete env.RUSTY_V8_SRC_BINDING_PATH;
    delete env.V8_FROM_SOURCE;

    const builder = Bun.spawn(
      [
        "python3", "scripts/build_codex_package.py", "--cargo", cargo,
        "--variant", "codex", "--target", CODEX_TARGET,
        "--package-dir", packageDirectory,
      ],
      { cwd: source, env, stdout: "inherit", stderr: "inherit" },
    );
    if (await builder.exited) throw new Error("The pinned Codex package build failed.");
    checkSource();

    const licenses = join(packageDirectory, "licenses");
    await mkdir(licenses);
    await cp(join(root, "legal", "codex"), join(licenses, "codex"), { recursive: true });
    await cp(join(root, "legal", "ripgrep"), join(licenses, "ripgrep"), { recursive: true });
    const digests: Record<string, string> = {};
    await addDigests(packageDirectory, digests);
    const files = Object.fromEntries(Object.entries(digests).sort(([a], [b]) => a.localeCompare(b)));
    const manifest = { commit: CODEX_COMMIT, target: CODEX_TARGET, files };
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
