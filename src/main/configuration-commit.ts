import type { ConfigurationFile, ConfigurationSnapshot } from "./configuration-file";
import { checkoutState, configurationFile, gitOptions, readSnapshot } from "./configuration-file";
import { commandError, runCommand } from "./telete-runtime";
import { createFile, replaceFile } from "#src/filesystem/write";
import { git, gitValue } from "./telete-project";
import type { DeepReadonly } from "#src/shared/readonly";
import type { TeleteConfigSaveResult } from "#src/shared/telete-configuration";
import { rm } from "node:fs/promises";

const indexStatusPosition = 2;
const privateFileMode = 0o600;
const commitTimeout = 30_000;
const saveError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return "Git could not commit the Telete configuration.";
};
const hasStagedChanges = (change: string): boolean =>
  change.startsWith("u ") || (change.startsWith("1 ") && change[indexStatusPosition] !== ".");

const verifyStaging = (change: string): void => {
  if (hasStagedChanges(change)) {
    throw new Error("Resolve or unstage the existing Git changes to this configuration before saving.");
  }
};

const verifyOriginal = async (path: string, expected: ConfigurationFile): Promise<void> => {
  const current = await configurationFile(path);
  if (!current || current.mode !== expected.mode || !current.data.equals(expected.data)) {
    throw new Error("The configuration file changed during the save.");
  }
};

const writeConfiguration = async (path: string, { data, mode }: ConfigurationFile, expected: ConfigurationFile | null): Promise<void> => {
  if (!expected) { return createFile(path, data, mode); }
  return replaceFile(path, data, { mode, verify: async () => verifyOriginal(path, expected) });
};

class SaveState {
  public readonly repository: string;
  public readonly snapshot: ConfigurationSnapshot;
  public readonly data: DeepReadonly<Buffer>;
  public written = false;
  public addedIntent = false;
  public constructor(repository: string, snapshot: ConfigurationSnapshot, data: DeepReadonly<Buffer>) {
    this.repository = repository;
    this.snapshot = snapshot;
    this.data = data;
  }
  public async stage(): Promise<void> {
    const { file, original, checkout, document } = this.snapshot;
    if (original?.data.equals(this.data) !== true) {
      await writeConfiguration(file, { data: this.data, mode: original?.mode ?? privateFileMode }, original);
      this.written = true;
    }
    if (!original || checkout.change.startsWith("?")) {
      await gitValue(this.repository, ...gitOptions, "add", "--intent-to-add", "--", document.path);
      this.addedIntent = true;
    }
  }
}
const restoreFile = async ({ file, original }: ConfigurationSnapshot, data: DeepReadonly<Buffer>): Promise<void> => {
  const current = await configurationFile(file);
  if (!current || current.mode !== (original?.mode ?? privateFileMode) || !current.data.equals(data)) {
    return;
  }
  if (!original) {
    await rm(file);
    return;
  }
  await writeConfiguration(file, original, current);
};
const restoreConfiguration = async (
  repository: string,
  snapshot: ConfigurationSnapshot,
  { data, written, addedIntent }: { readonly data: DeepReadonly<Buffer>; readonly written: boolean; readonly addedIntent: boolean },
): Promise<void> => {
  const {
    checkout,
    document: { path },
  } = snapshot;
  const pending = await checkoutState(repository, path);
  if (pending.commit !== checkout.commit || pending.branch !== checkout.branch || hasStagedChanges(pending.change)) {
    return;
  }
  if (addedIntent && pending.change.startsWith("1 .A ")) {
    await gitValue(repository, ...gitOptions, "rm", "--cached", "--quiet", "--", path);
  }
  if (!written) {
    return;
  }
  await restoreFile(snapshot, data);
};

const unchanged = (document: ConfigurationSnapshot["document"]): TeleteConfigSaveResult =>
  // oxlint-disable-next-line unicorn/no-null -- The editor displays a null commit for an unchanged configuration.
  ({ commit: null, document });

const commitPath = async (repository: string, path: string): Promise<void> => {
  const result = await runCommand(git, [...gitOptions, "commit", "--only", "--message", "Configure Telete", "--", path], {
    cwd: repository,
    timeout: commitTimeout,
  });
  if (result.error) {
    throw commandError(result, "Git could not commit the Telete configuration.");
  }
};
const commitStaged = async ({ repository, snapshot, data }: Readonly<SaveState>): Promise<TeleteConfigSaveResult | undefined> => {
  const {
    file,
    checkout,
    document: { path },
  } = snapshot;
  const pending = await readSnapshot(repository, path, file);
  if (
    pending.checkout.commit !== checkout.commit ||
    pending.checkout.branch !== checkout.branch ||
    pending.original?.mode !== (snapshot.original?.mode ?? privateFileMode) ||
    !pending.original.data.equals(data)
  ) {
    throw new Error("The configuration or checkout changed during the save.");
  }
  verifyStaging(pending.checkout.change);
  if (!pending.checkout.change) {
    return unchanged(pending.document);
  }
  await commitPath(repository, path);
  // oxlint-disable-next-line no-undefined -- The caller reads the new commit after the rollback window ends.
  return undefined;
};

const saveConfiguration = async (save: Readonly<SaveState>): Promise<TeleteConfigSaveResult | undefined> => {
  try {
    await save.stage();
    return await commitStaged(save);
  } catch (error) {
    try {
      await restoreConfiguration(save.repository, save.snapshot, save);
    } catch {
      throw new Error(`${saveError(error)} Review the configuration file and Git index before retrying.`, { cause: error });
    }
    throw error;
  }
};

const checkTracking = (change: string): void => {
  if (change.startsWith("!")) {
    throw new Error("Make the configuration eligible for Git tracking before saving.");
  }
  verifyStaging(change);
};
const commitConfiguration = async (
  repository: string,
  snapshot: ConfigurationSnapshot,
  source: string,
): Promise<TeleteConfigSaveResult> => {
  const { checkout, document, original } = snapshot;
  checkTracking(checkout.change);
  const data = Buffer.from(source);
  if (original?.data.equals(data) === true && !checkout.change) {
    return unchanged(document);
  }
  const noChange = await saveConfiguration(new SaveState(repository, snapshot, data));
  if (noChange) {
    return noChange;
  }
  const saved = await readSnapshot(repository, document.path, snapshot.file);
  return { commit: saved.checkout.commit, document: saved.document };
};
export { commitConfiguration };
