import { commitPattern, gitValue } from "./telete-project";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteConfigDocument } from "#src/shared/telete-configuration";
import { createHash } from "node:crypto";
import { isDefined } from "#src/shared/optional";
import { isMissingFile } from "#src/filesystem/directories";
import { withRegularFile } from "#src/filesystem/read";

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
  try {
    return await withRegularFile(path, async (handle, entry) => ({
      data: await handle.readFile(),
      // oxlint-disable-next-line eslint/no-bitwise -- Preserve only the file permission bits.
      mode: entry.mode & permissionBits,
    }), "Select a regular file for the Telete configuration.");
  } catch (error) {
    if (!isMissingFile(error)) { throw error; }
    // oxlint-disable-next-line unicorn/no-null -- An absent regular file has no original contents.
    return null;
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

export {
  checkoutState,
  configurationFile,
  gitOptions,
  readSnapshot,
  type ConfigurationFile,
  type ConfigurationSnapshot,
};
