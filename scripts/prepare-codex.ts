import { CODEX_TARGET, CODEX_VERSION, sha256File, verifyCodexPackage } from "#src/main/pin";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { isMissingFile } from "#src/main/private-json";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const localDirectory = (): string => {
  const configured = Bun.env.PRINCIPIA_CODEX_BUILD_DIR ?? "";
  if (configured === "") {
    return path.join(root, ".local");
  }
  return path.resolve(configured);
};

const local = localDirectory();
const destination = path.join(local, "codex");
const archiveUrl = `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-package-${CODEX_TARGET}.tar.gz`;
const archiveDigest = "5cd7fc4752b7f9043fcbbf006ebe3bc733c7171ee5cdbf116fd43df1949b9736";

const downloadPackage = async (archive: string): Promise<void> => {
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
};

const extractPackage = async (archive: string, directory: string): Promise<void> => {
  await mkdir(directory);
  // Principia ships without the optional voice runtime.
  const extract = Bun.spawn(
    ["tar", "-xzf", archive, "-C", directory, "bin", "codex-path", "codex-package.json"],
    { stderr: "inherit" },
  );
  if (await extract.exited) {
    throw new Error("Could not extract the pinned Codex release.");
  }
  await mkdir(path.join(directory, "codex-resources"));
  const licenses = path.join(directory, "licenses");
  await mkdir(licenses);
  await cp(path.join(root, "legal", "codex"), path.join(licenses, "codex"), { recursive: true });
  await cp(path.join(root, "legal", "ripgrep"), path.join(licenses, "ripgrep"), { recursive: true });
};

const fileNames = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    const name = path.relative(directory, path.join(entry.parentPath, entry.name));
    if (entry.isFile()) {
      names.push(name);
    } else if (!entry.isDirectory()) {
      throw new Error(`Unexpected entry in the Codex package at ${name}.`);
    }
  }
  return names.toSorted((left, right) => left.localeCompare(right));
};

const writeManifest = async (directory: string): Promise<void> => {
  const names = await fileNames(directory);
  // Array.fromAsync waits for each hash before opening the next file.
  const digests = await Array.fromAsync(names, async (name): Promise<[string, string]> =>
    [name, await sha256File(path.join(directory, name))]);
  const manifest = { files: Object.fromEntries(digests), target: CODEX_TARGET, version: CODEX_VERSION };
  await writeFile(path.join(directory, "principia-pin.json"), `${JSON.stringify(manifest)}\n`);
  await verifyCodexPackage(directory);
};

const movePrevious = async (previous: string): Promise<boolean> => {
  try {
    await rename(destination, previous);
    return true;
  } catch (error) {
    if (isMissingFile(error)) {
      return false;
    }
    throw error;
  }
};

const replacePackage = async (directory: string, previous: string): Promise<void> => {
  const movedPrevious = await movePrevious(previous);
  try {
    await rename(directory, destination);
  } catch (error) {
    if (movedPrevious) {
      await rename(previous, destination);
    }
    throw error;
  }
};

const stagePackage = async (): Promise<void> => {
  await mkdir(local, { recursive: true });
  const staging = await mkdtemp(path.join(local, "codex-stage-"));
  const directory = path.join(staging, "package");
  const archive = path.join(staging, "codex.tar.gz");
  try {
    await downloadPackage(archive);
    await extractPackage(archive, directory);
    await writeManifest(directory);
    await replacePackage(directory, path.join(staging, "previous"));
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
};

const prepare = async (): Promise<void> => {
  if (process.platform !== "darwin" || process.arch !== "arm64") {
    throw new Error(`Prepare the first release on an Apple silicon Mac (${process.platform}/${process.arch}).`);
  }
  try {
    await verifyCodexPackage(destination);
  } catch {
    await stagePackage();
    process.stdout.write(`Prepared the pinned Codex package at ${destination}.\n`);
    return;
  }
  process.stdout.write(`Verified the existing pinned Codex package at ${destination}.\n`);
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
