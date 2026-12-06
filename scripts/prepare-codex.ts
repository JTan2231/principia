import { CODEX_TARGET, CODEX_VERSION, sha256File, verifyCodexPackage } from "../src/main/pin";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { isMissingFile } from "../src/main/private-json";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const buildDir = Bun.env.PRINCIPIA_CODEX_BUILD_DIR ?? "";
let local = path.join(root, ".local");
if (buildDir !== "") {
  local = path.resolve(buildDir);
}
const destination = path.join(local, "codex");
const archiveUrl = `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${CODEX_TARGET}.tar.gz`;
const archiveDigest = "60613f4f92d319ffc3065b8c07bb1339069eaec7b8e29050c69aed1f59224ef5";

const addDigests = async (directory: string, files: Record<string, string>, prefix = ""): Promise<void> => {
  // Process one entry at a time to limit open files.
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    const relativePath = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      await addDigests(entryPath, files, `${relativePath}/`);
    } else if (entry.isFile()) {
      files[relativePath] = await sha256File(entryPath);
    } else {
      throw new Error(`Unexpected entry in the Codex package at ${relativePath}.`);
    }
  }
};

const prepare = async (): Promise<void> => {
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error(`Prepare the first release on an Apple silicon Mac (${CODEX_TARGET}).`);
  }
  if ((await verifyCodexPackage(destination).catch(() => "")) !== "") {
    process.stdout.write(`Verified the existing pinned Codex package at ${destination}.\n`);
    return;
  }

  await mkdir(local, { recursive: true });
  const staging = await mkdtemp(path.join(local, "codex-stage-"));
  const packageDirectory = path.join(staging, "package");

  try {
    const archive = path.join(staging, "codex.tar.gz");
    const download = Bun.spawn(
      ["curl", "--fail", "--location", "--silent", "--show-error", "--retry", "2", "--output", archive, archiveUrl],
      { stderr: "inherit" },
    );
    if (await download.exited) {
      throw new Error("Could not download the pinned Codex release.");
    }
    if ((await sha256File(archive)) !== archiveDigest) {
      throw new Error("The Codex release checksum does not match.");
    }

    await mkdir(packageDirectory);
    // Principia ships without the optional voice runtime.
    const extract = Bun.spawn(
      ["tar", "-xzf", archive, "-C", packageDirectory, "bin", "codex-path", "codex-package.json"],
      { stderr: "inherit" },
    );
    if (await extract.exited) {
      throw new Error("Could not extract the pinned Codex release.");
    }
    await mkdir(path.join(packageDirectory, "codex-resources"));

    const licenses = path.join(packageDirectory, "licenses");
    await mkdir(licenses);
    await cp(path.join(root, "legal", "codex"), path.join(licenses, "codex"), { recursive: true });
    await cp(path.join(root, "legal", "ripgrep"), path.join(licenses, "ripgrep"), { recursive: true });
    const digests: Record<string, string> = {};
    await addDigests(packageDirectory, digests);
    const files = Object.fromEntries(Object.entries(digests).toSorted(([left], [right]) => left.localeCompare(right)));
    const manifest = { version: CODEX_VERSION, target: CODEX_TARGET, files };
    await writeFile(path.join(packageDirectory, "principia-pin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await verifyCodexPackage(packageDirectory);

    const previous = path.join(staging, "previous");
    const movedPrevious = await rename(destination, previous).then(() => true).catch((error: unknown) => {
      if (!isMissingFile(error)) {
        throw error;
      }
      return false;
    });
    try {
      await rename(packageDirectory, destination);
    } catch (error) {
      if (movedPrevious) {
        await rename(previous, destination);
      }
      throw error;
    }
    process.stdout.write(`Prepared the pinned Codex package at ${destination}.\n`);
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
};

try {
  await prepare();
} catch (error) {
  if (error instanceof Error) {
    process.stderr.write(`${error.message}\n`);
  } else {
    process.stderr.write(`${String(error)}\n`);
  }
  process.exitCode = 1;
}
