import { chmod, link, open, rename, rm, writeFile } from "node:fs/promises";
import { commitPattern, gitValue } from "./telete-project";
import { createHash, randomUUID } from "node:crypto";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteConfigDocument } from "#src/shared/telete-configuration";
import { constants } from "node:fs";
import { isDefined } from "#src/shared/optional";
import { isMissingFile } from "./private-json";
import nodePath from "node:path";

const permissionBits = 0o777;
const gitOptions = ["-c", "core.hooksPath=/dev/null", "--literal-pathspecs"];
interface ConfigurationFile {
  readonly data: DeepReadonly<Buffer>;
  readonly mode: number;
}
interface Checkout {
  readonly commit: string;
  readonly branch: string;
  readonly change: string;
}
interface ConfigurationSnapshot {
  readonly file: string;
  readonly original: ConfigurationFile | null;
  readonly checkout: Checkout;
  readonly document: Readonly<TeleteConfigDocument>;
}

const configurationFile = async (path: string): Promise<ConfigurationFile | null> => {
  // oxlint-disable-next-line eslint/no-bitwise -- Combine the POSIX flags to read only regular files without following links.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const handle = await open(path, flags).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") {
      throw new Error("Select a regular file for the Telete configuration.");
    }
    if (!isMissingFile(error)) {
      throw error;
    }
    // oxlint-disable-next-line unicorn/no-null -- An absent regular file has no original contents.
    return null;
  });
  if (!handle) {
    // oxlint-disable-next-line unicorn/no-null -- A new config snapshot has no original file.
    return null;
  }
  try {
    const entry = await handle.stat();
    if (!entry.isFile()) {
      throw new Error("Select a regular file for the Telete configuration.");
    }
    // oxlint-disable-next-line eslint/no-bitwise -- Preserve only the file permission bits.
    return { data: await handle.readFile(), mode: entry.mode & permissionBits };
  } finally {
    await handle.close();
  }
};

const checkoutState = async (repository: string, path: string): Promise<Checkout> => {
  const status = await gitValue(
    repository,
    ...gitOptions,
    "--no-optional-locks",
    "status",
    "--porcelain=v2",
    "--branch",
    "-z",
    "--untracked-files=all",
    "--ignored=matching",
    "--no-renames",
    "--",
    path,
  );
  const records = status.split("\0");
  const commit = records.find((record) => record.startsWith("# branch.oid "))?.slice("# branch.oid ".length);
  const branch = records.find((record) => record.startsWith("# branch.head "))?.slice("# branch.head ".length);
  if (!isDefined(commit) || !isDefined(branch) || !commit || !branch || (commit !== "(initial)" && !commitPattern.test(commit))) {
    throw new Error("Git could not read the checkout revision.");
  }
  const change = records.find((record) => record.length > 0 && !record.startsWith("# ")) ?? "";
  // oxlint-disable-next-line sort-keys -- Snapshot fingerprints include this checkout property order.
  return { commit, branch, change };
};

const readSnapshot = async (repository: string, path: string, file: string): Promise<ConfigurationSnapshot> => {
  const [original, checkout] = await Promise.all([configurationFile(file), checkoutState(repository, path)]);
  // oxlint-disable-next-line sort-keys -- Existing editor versions identify snapshots by this serialized property order.
  const fingerprint = createHash("sha256").update(JSON.stringify({ file, checkout, mode: original?.mode }));
  if (original) {
    fingerprint.update(original.data);
  }
  const document: TeleteConfigDocument = {
    path,
    source: original?.data.toString("utf8") ?? "{}\n",
    version: fingerprint.digest("hex"),
  };
  return { checkout, document, file, original };
};

const verifyOriginal = async (path: string, expected: ConfigurationFile): Promise<void> => {
  const current = await configurationFile(path);
  if (!current || current.mode !== expected.mode || !current.data.equals(expected.data)) {
    throw new Error("The configuration file changed during the save.");
  }
};

const writeConfiguration = async (path: string, { data, mode }: ConfigurationFile, expected: ConfigurationFile | null): Promise<void> => {
  const temporary = nodePath.join(nodePath.dirname(path), `.principia-telete-${randomUUID()}`);
  try {
    await writeFile(temporary, data, { flag: "wx", mode });
    await chmod(temporary, mode);
    if (expected) {
      await verifyOriginal(path, expected);
      await rename(temporary, path);
    } else {
      await link(temporary, path);
    }
  } finally {
    await rm(temporary, { force: true });
  }
};

export {
  checkoutState,
  configurationFile,
  gitOptions,
  readSnapshot,
  writeConfiguration,
  type ConfigurationFile,
  type ConfigurationSnapshot,
};
